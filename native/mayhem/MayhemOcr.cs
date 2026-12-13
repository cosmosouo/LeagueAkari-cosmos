using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using Windows.Foundation;
using Windows.Graphics.Imaging;
using Windows.Media.Ocr;
using Windows.Storage.Streams;
using Point = System.Drawing.Point;

// Only runs while a Mayhem match is in progress. Only the three title strips
// are processed locally. No frames or OCR logs are written to disk.
internal static class MayhemOcr
{
    [StructLayout(LayoutKind.Sequential)]
    private struct Rect { public int Left, Top, Right, Bottom; }

    [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out int pid);
    [DllImport("user32.dll")] private static extern bool GetClientRect(IntPtr window, out Rect rect);
    [DllImport("user32.dll")] private static extern bool ClientToScreen(IntPtr window, ref Point point);
    [DllImport("user32.dll")] private static extern bool GetCursorPos(out Point point);
    [DllImport("user32.dll")] private static extern short GetAsyncKeyState(int button);
    [DllImport("user32.dll")] private static extern bool SetProcessDpiAwarenessContext(IntPtr context);

    private static readonly JavaScriptSerializer Json = new JavaScriptSerializer();

    private static OcrEngine CreateEngine()
    {
        var language = OcrEngine.AvailableRecognizerLanguages.FirstOrDefault(
            item => item.LanguageTag.StartsWith("zh-Hans") || item.LanguageTag == "zh-CN");
        return language == null ? OcrEngine.TryCreateFromUserProfileLanguages() : OcrEngine.TryCreateFromLanguage(language);
    }

    private static Rectangle GameArea(IntPtr window)
    {
        int pid;
        Rect rect;
        var origin = new Point();
        if (window == IntPtr.Zero || GetWindowThreadProcessId(window, out pid) == 0 ||
            !GetClientRect(window, out rect) || !ClientToScreen(window, ref origin) ||
            rect.Right < 640 || rect.Bottom < 480) return Rectangle.Empty;

        using (var process = Process.GetProcessById(pid))
        {
            if (!String.Equals(process.ProcessName, "League of Legends", StringComparison.OrdinalIgnoreCase))
                return Rectangle.Empty;
        }
        return new Rectangle(origin.X, origin.Y, rect.Right, rect.Bottom);
    }

    private static int Center(Rectangle area, int slot)
    {
        return area.Left + area.Width / 2 + (int)Math.Round((slot - 1) * area.Height * 0.342);
    }

    private static string[] Recognize(Bitmap image, OcrEngine engine)
    {
        var titles = new string[3];
        var bitmap = image.LockBits(new Rectangle(0, 0, image.Width, image.Height), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
        var bytes = new byte[bitmap.Stride * bitmap.Height];
        Marshal.Copy(bitmap.Scan0, bytes, 0, bytes.Length);
        image.UnlockBits(bitmap);
        for (int index = 0; index < bytes.Length; index += 4)
        {
            // League uses light titles on a dark card. Flatten highlights and card textures.
            int light = (bytes[index + 2] * 2 + bytes[index + 1] * 3 + bytes[index]) / 6;
            byte gray = (byte)Math.Max(0, Math.Min(255, (192 - light) * 3));
            bytes[index] = bytes[index + 1] = bytes[index + 2] = gray;
            bytes[index + 3] = 255;
        }
        using (var writer = new DataWriter())
        {
            writer.WriteBytes(bytes);
            using (var input = SoftwareBitmap.CreateCopyFromBuffer(writer.DetachBuffer(), BitmapPixelFormat.Bgra8, image.Width, image.Height, BitmapAlphaMode.Ignore))
            {
                var operation = engine.RecognizeAsync(input);
                while (operation.Status == AsyncStatus.Started) Thread.Sleep(5);
                var result = operation.GetResults();
                foreach (var line in result.Lines)
                {
                    foreach (var word in line.Words)
                    {
                        var box = word.BoundingRect;
                        int slot = (int)((box.Y + box.Height / 2) / (image.Height / 3));
                        if (slot >= 0 && slot < 3) titles[slot] += word.Text;
                    }
                }
                operation.Close();
            }
        }
        return titles;
    }

    private static string[] Scan(Rectangle area, OcrEngine engine)
    {
        int width = (int)(area.Height * 0.306);
        int height = (int)(area.Height * 0.056);
        using (var strip = new Bitmap(width, height))
        using (var page = new Bitmap(392, 288))
        using (var capture = Graphics.FromImage(strip))
        using (var target = Graphics.FromImage(page))
        {
            target.Clear(Color.Black);
            for (int slot = 0; slot < 3; slot++)
            {
                capture.CopyFromScreen(Center(area, slot) - width / 2, area.Top + (int)(area.Height * 0.382), 0, 0, strip.Size);
                target.DrawImage(strip, 0, slot * 96 + 12, 392, 72);
            }
            return Recognize(page, engine);
        }
    }

    private static void Main(string[] args)
    {
        Console.OutputEncoding = new UTF8Encoding(false);
        SetProcessDpiAwarenessContext(new IntPtr(-4));
        var engine = CreateEngine();
        if (args.Length == 1 && args[0] == "--self-test")
        {
            if (engine == null) throw new InvalidOperationException("No Windows OCR language installed");
            using (var page = new Bitmap(392, 288))
            using (var graphics = Graphics.FromImage(page))
            using (var font = new Font("Microsoft YaHei", 24, FontStyle.Bold))
            {
                graphics.Clear(Color.Black);
                var names = new[] { "\u547d\u8fd0\u4e4b\u6b66\u5668", "\u79d8\u672f\u51b2\u62f3", "\u53cc\u5200\u6d41" };
                for (int slot = 0; slot < 3; slot++) graphics.DrawString(names[slot], font, Brushes.White, 32, slot * 96 + 25);
                Console.WriteLine(Json.Serialize(Recognize(page, engine)));
            }
            return;
        }

        // Electron owns this pipe. Closing it also terminates an orphaned helper.
        new Thread(() => { Console.ReadLine(); Environment.Exit(0); }) { IsBackground = true }.Start();
        var clock = Stopwatch.StartNew();
        var lastPick = new Stopwatch();
        var previous = Rectangle.Empty;
        var lastTitles = new string[3];
        bool down = false;
        while (true)
        {
            try
            {
                var window = GetForegroundWindow();
                var area = GameArea(window);
                if (area != previous)
                {
                    Console.WriteLine(Json.Serialize(new { x = area.X, y = area.Y, width = area.Width, height = area.Height, ocr = engine != null }));
                    previous = area;
                    lastTitles = new string[3];
                    clock.Restart();
                }
                if (area.IsEmpty || engine == null) { Thread.Sleep(200); continue; }

                Point cursor;
                if (lastPick.ElapsedMilliseconds > 2000)
                {
                    Console.WriteLine(Json.Serialize(new { clicked = -1 }));
                    lastPick.Reset();
                }
                bool pressed = GetAsyncKeyState(1) < 0;
                if (pressed && !down && lastTitles.Count(title => !String.IsNullOrEmpty(title)) >= 2 && GetCursorPos(out cursor) && cursor.Y > area.Top + area.Height * 0.22 && cursor.Y < area.Top + area.Height * 0.72)
                {
                    for (int slot = 0; slot < 3; slot++)
                        if (Math.Abs(cursor.X - Center(area, slot)) < area.Height * 0.15)
                        {
                            Console.WriteLine(Json.Serialize(new { clicked = slot }));
                            lastPick.Restart();
                        }
                }
                down = pressed;
                if (clock.ElapsedMilliseconds >= 650)
                {
                    var titles = Scan(area, engine);
                    if (GetForegroundWindow() == window && !titles.SequenceEqual(lastTitles))
                    {
                        Console.WriteLine(Json.Serialize(new { titles }));
                        lastTitles = titles;
                    }
                    clock.Restart();
                }
            }
            catch (Exception) { Thread.Sleep(400); }
            Thread.Sleep(32);
        }
    }
}
