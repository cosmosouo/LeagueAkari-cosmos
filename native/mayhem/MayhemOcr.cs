using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.IO;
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

// Process the foreground game's card titles, shop header and HUD locally.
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

    private static int Center(Rectangle area, int slot, int count)
    {
        return area.Left + area.Width / 2 + (int)Math.Round((slot - (count - 1) / 2.0) * area.Height * 0.340);
    }

    private static OcrResult Recognize(Bitmap image, OcrEngine engine)
    {
        var bitmap = image.LockBits(new Rectangle(0, 0, image.Width, image.Height), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
        var bytes = new byte[bitmap.Stride * bitmap.Height];
        Marshal.Copy(bitmap.Scan0, bytes, 0, bytes.Length);
        image.UnlockBits(bitmap);
        for (int index = 0; index < bytes.Length; index += 4)
        {
            // League uses light titles on a dark card. Flatten highlights and card textures.
            int light = (bytes[index + 2] * 2 + bytes[index + 1] * 3 + bytes[index]) / 6;
            byte gray = (byte)Math.Max(0, Math.Min(255, (200 - light) * 11 / 5));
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
                operation.Close();
                return result;
            }
        }
    }

    private static string ExtractCenteredTitle(IEnumerable<OcrWord> words, int cellWidth, out double centerError)
    {
        centerError = cellWidth;
        var ordered = words.OrderBy(word => word.BoundingRect.X).ToList();
        if (ordered.Count == 0) return null;

        // Separate distant edge fragments (card borders or adjacent card titles) from the centered title.
        var clusters = new List<List<OcrWord>>();
        var current = new List<OcrWord> { ordered[0] };
        double maxGap = cellWidth * 0.11;
        for (int i = 1; i < ordered.Count; i++)
        {
            var previous = current[current.Count - 1];
            if (ordered[i].BoundingRect.Left - previous.BoundingRect.Right > maxGap)
            {
                clusters.Add(current);
                current = new List<OcrWord> { ordered[i] };
            }
            else
            {
                current.Add(ordered[i]);
            }
        }
        clusters.Add(current);

        double center = cellWidth / 2.0;
        double bandLeft = cellWidth * 0.36;
        double bandRight = cellWidth * 0.64;
        List<OcrWord> best = null;
        double bestError = double.MaxValue;
        foreach (var cluster in clusters)
        {
            double left = cluster.Min(word => word.BoundingRect.Left);
            double right = cluster.Max(word => word.BoundingRect.Right);
            double error = Math.Abs((left + right) / 2.0 - center);
            bool coversCenter = cluster.Any(word => word.BoundingRect.Left < bandRight && word.BoundingRect.Right > bandLeft);
            if (!coversCenter || error > cellWidth * 0.18) continue;
            if (error < bestError)
            {
                bestError = error;
                best = cluster;
            }
        }

        if (best == null) return null;
        centerError = bestError;
        return String.Concat(best.Select(word => word.Text));
    }

    private static void DrawSlot(Graphics target, Bitmap strip, Rectangle frame, int slot, int count, int width, double scale, int yOffset, int cellHeight)
    {
        int x = Center(frame, slot, count) - width / 2;
        int sourceX = Math.Max(0, x);
        int sourceRight = Math.Min(strip.Width, x + width);
        if (sourceRight <= sourceX) return;

        int destX = (int)Math.Round((sourceX - x) * scale);
        int destWidth = Math.Max(1, (int)Math.Round((sourceRight - sourceX) * scale));
        target.DrawImage(strip, new Rectangle(destX, yOffset, destWidth, cellHeight), sourceX, 0, sourceRight - sourceX, strip.Height, GraphicsUnit.Pixel);
    }

    private static string ScanSingleSlot(Bitmap strip, Rectangle frame, int slot, int count, int width, OcrEngine engine)
    {
        const int cellHeight = 128;
        const int padY = 44;
        double scale = cellHeight / (double)Math.Max(1, strip.Height);
        int cellWidth = Math.Max(1, (int)Math.Round(width * scale));
        using (var page = new Bitmap(cellWidth, cellHeight + padY * 2))
        using (var target = Graphics.FromImage(page))
        {
            target.Clear(Color.Black);
            target.InterpolationMode = InterpolationMode.HighQualityBicubic;
            target.PixelOffsetMode = PixelOffsetMode.HighQuality;
            DrawSlot(target, strip, frame, slot, count, width, scale, padY, cellHeight);
            double error;
            var title = ExtractCenteredTitle(Recognize(page, engine).Lines.SelectMany(line => line.Words), cellWidth, out error);
            return title != null && title.Length >= 2 ? title : null;
        }
    }

    private static string[] ScanTitles(Bitmap strip, int gameHeight, OcrEngine engine)
    {
        // Both layouts come from one frame so a reroll cannot mix adjacent cards.
        var frame = new Rectangle(0, 0, strip.Width, gameHeight);
        int width = Math.Max(1, (int)Math.Round(gameHeight * 0.248));
        const int cellHeight = 112;
        const int padY = 36;
        const int rowStep = cellHeight + padY * 2;
        double scale = cellHeight / (double)Math.Max(1, strip.Height);
        int cellWidth = Math.Max(1, (int)Math.Round(width * scale));
        using (var page = new Bitmap(cellWidth, rowStep * 7))
        using (var target = Graphics.FromImage(page))
        {
            target.Clear(Color.Black);
            target.InterpolationMode = InterpolationMode.HighQualityBicubic;
            target.PixelOffsetMode = PixelOffsetMode.HighQuality;
            int row = 0;
            for (int count = 3; count <= 4; count++)
            for (int slot = 0; slot < count; slot++)
            {
                DrawSlot(target, strip, frame, slot, count, width, scale, row++ * rowStep + padY, cellHeight);
            }
            var titles = new string[7];
            var errors = new double[7];
            var lines = Recognize(page, engine).Lines.SelectMany(line => line.Words)
                .GroupBy(word => (int)((word.BoundingRect.Y + word.BoundingRect.Height / 2) / rowStep));
            foreach (var line in lines)
            {
                if (line.Key < 0 || line.Key >= titles.Length) continue;
                double error;
                var title = ExtractCenteredTitle(line, cellWidth, out error);
                if (title != null)
                {
                    titles[line.Key] = title;
                    errors[line.Key] = error;
                }
            }
            var three = titles.Take(3).ToArray();
            var four = titles.Skip(3).ToArray();
            int threeCount = CountTitles(three);
            int fourCount = CountTitles(four);
            string[] chosen;
            if (fourCount != threeCount)
            {
                chosen = fourCount > threeCount ? four : three;
            }
            else if (fourCount == 0)
            {
                chosen = three;
            }
            else
            {
                double threeError = errors.Take(3).Where((_, i) => three[i] != null && three[i].Length >= 2).Sum();
                double fourError = errors.Skip(3).Where((_, i) => four[i] != null && four[i].Length >= 2).Sum();
                chosen = fourError < threeError ? four : three;
            }

            // Retry empty slots individually once a card layout is confirmed.
            if (CountTitles(chosen) >= 2)
            {
                for (int slot = 0; slot < chosen.Length; slot++)
                {
                    if (chosen[slot] != null && chosen[slot].Length >= 2) continue;
                    var recovered = ScanSingleSlot(strip, frame, slot, chosen.Length, width, engine);
                    if (recovered != null) chosen[slot] = recovered;
                }
            }
            return chosen;
        }
    }

    private static int CountTitles(string[] titles)
    {
        return titles.Count(title => title != null && title.Length >= 2);
    }

    private sealed class Offer
    {
        public IntPtr Window;
        public Rectangle Area;
        public int Count;
    }

    private static volatile Offer activeOffer;

    private static int ClickedSlot(Rectangle area, int count, Point cursor)
    {
        if (cursor.Y <= area.Top + area.Height * 0.17 || cursor.Y >= area.Top + area.Height * 0.66) return -1;
        for (int slot = 0; slot < count; slot++)
            if (Math.Abs(cursor.X - Center(area, slot, count)) < area.Height * 0.15) return slot;
        return -1;
    }

    // OCR can take longer than a mouse press. Only sample while cards are visible.
    private static void WatchChoice()
    {
        var lastPick = new Stopwatch();
        bool down = false;
        while (true)
        {
            var offer = activeOffer;
            if (lastPick.ElapsedMilliseconds > 2000)
            {
                Console.WriteLine("{\"clicked\":-1}");
                lastPick.Reset();
            }
            if (offer == null || GetForegroundWindow() != offer.Window)
            {
                down = false;
                Thread.Sleep(40);
                continue;
            }
            Point cursor;
            bool pressed = GetAsyncKeyState(1) < 0;
            if (pressed && !down && GetCursorPos(out cursor))
            {
                int slot = ClickedSlot(offer.Area, offer.Count, cursor);
                if (slot >= 0 && offer == activeOffer)
                {
                    Console.WriteLine("{{\"clicked\":{0}}}", slot);
                    lastPick.Restart();
                }
            }
            down = pressed;
            Thread.Sleep(12);
        }
    }

    private static bool ShopVisible(Bitmap header, OcrEngine engine)
    {
        string text = String.Concat(Recognize(header, engine).Text.Where(Char.IsLetter)).ToLowerInvariant();
        var labels = new[] { "推荐", "所有物品", "所有装备", "装备方案", "装备套装", "道具套装", "可合成", "點擊進行搜尋", "推薦", "裝備方案", "recommended", "allitems", "itemsets", "buildsinto" };
        return labels.Count(label => text.Contains(label)) >= 2;
    }

    private static Bitmap Capture(Rectangle area, double top, double height, double width)
    {
        int w = Math.Min(area.Width, (int)(area.Height * width));
        var strip = new Bitmap(w, (int)(area.Height * height));
        using (var graphics = Graphics.FromImage(strip))
            graphics.CopyFromScreen(area.Left + (area.Width - w) / 2, area.Top + (int)(area.Height * top), 0, 0, strip.Size);
        return strip;
    }

    private static void ReadIcons()
    {
        string line;
        while ((line = Console.ReadLine()) != null)
        {
            var parts = line.Split(' ');
            int id;
            if (parts.Length != 2 || !Int32.TryParse(parts[0], out id)) continue;
            try
            {
                using (var stream = new MemoryStream(Convert.FromBase64String(parts[1])))
                using (var icon = new Bitmap(stream)) HudIcons.Add(id, icon);
            }
            catch (ArgumentException) { }
        }
        Environment.Exit(0);
    }

    private static void SelfTest(OcrEngine engine, string[] args)
    {
        if (engine == null) throw new InvalidOperationException("No Windows OCR language installed");
        var names = new[] { "练腿日", "海克斯科技龙魂", "大力", "吵闹鬼" };
        using (var font = new Font("Microsoft YaHei", 19, FontStyle.Bold, GraphicsUnit.Pixel))
        using (var format = new StringFormat { Alignment = StringAlignment.Center })
        using (var borderPen = new Pen(Color.FromArgb(240, 215, 145), 2f))
        using (var strip = new Bitmap(1534, 40))
        using (var graphics = Graphics.FromImage(strip))
        {
            graphics.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
            foreach (int count in new[] { 3, 4, 4, 3 })
            {
                graphics.Clear(Color.Black);
                for (int slot = 0; slot < count; slot++)
                {
                    int center = Center(new Rectangle(0, 0, strip.Width, 1080), slot, count);
                    graphics.DrawLine(borderPen, center - 150, 0, center - 150, strip.Height);
                    graphics.DrawLine(borderPen, center + 150, 0, center + 150, strip.Height);
                    graphics.DrawString(names[slot], font, Brushes.White, center, 10, format);
                }
                var titles = ScanTitles(strip, 1080, engine);
                Console.WriteLine(Json.Serialize(titles));
                if (titles.Length != count || CountTitles(titles) != count) throw new InvalidOperationException("Bad card layout");
                var area = new Rectangle(-1440, 48, 1440, 1080);
                for (int slot = 0; slot < count; slot++)
                {
                    int x = Center(area, slot, count);
                    if (ClickedSlot(area, count, new Point(x, 500)) != slot || ClickedSlot(area, count, new Point(x, 820)) != -1)
                        throw new InvalidOperationException("Bad card hit test");
                }
            }
            graphics.Clear(Color.Black);
            for (int slot = 0; slot < 4; slot += 3)
                graphics.DrawString(names[slot], font, Brushes.White, Center(new Rectangle(0, 0, strip.Width, 1080), slot, 4), 10, format);
            var partial = ScanTitles(strip, 1080, engine);
            if (partial.Length != 4 || partial[0] == null || partial[3] == null || CountTitles(partial) != 2)
                throw new InvalidOperationException("Partial four-card layout lost a column");
            Console.WriteLine("Partial four-card layout and click positions passed");
            graphics.Clear(Color.Black);
            graphics.DrawString("推荐      所有物品      装备方案       可合成", font, Brushes.White, 20, 10);
            if (!ShopVisible(strip, engine)) throw new InvalidOperationException("Shop not detected");
            graphics.Clear(Color.Black);
            if (ShopVisible(strip, engine)) throw new InvalidOperationException("Unexpected shop");
            Console.WriteLine("Shop open / closed passed");
            if (args.Length > 1) HudIcons.Test(args[1]);
        }
    }

    private static void Main(string[] args)
    {
        Console.OutputEncoding = new UTF8Encoding(false);
        SetProcessDpiAwarenessContext(new IntPtr(-4));
        var engine = CreateEngine();
        if (args.Length >= 1 && args[0] == "--self-test")
        {
            SelfTest(engine, args);
            return;
        }

        // Electron owns this pipe. Closing it also terminates an orphaned helper.
        new Thread(ReadIcons) { IsBackground = true }.Start();
        new Thread(WatchChoice) { IsBackground = true }.Start();
        var clock = Stopwatch.StartNew();
        var previous = Rectangle.Empty;
        var lastTitles = new string[3];
        var lastIcons = new int[0];
        var stableIcons = new int[0];
        bool shop = false;
        while (true)
        {
            try
            {
                var window = GetForegroundWindow();
                var area = GameArea(window);
                if (area != previous)
                {
                    activeOffer = null;
                    Console.WriteLine(Json.Serialize(new { x = area.X, y = area.Y, width = area.Width, height = area.Height, ocr = engine != null }));
                    previous = area;
                    lastTitles = new string[3];
                    lastIcons = new int[0];
                    shop = false;
                    clock.Restart();
                }
                if (area.IsEmpty || engine == null) { Thread.Sleep(200); continue; }

                if (clock.ElapsedMilliseconds >= 420)
                {
                    string[] titles;
                    using (var strip = Capture(area, 0.390, 0.037, 1.42)) titles = ScanTitles(strip, area.Height, engine);
                    if (GetForegroundWindow() != window) continue;
                    bool visible;
                    using (var header = Capture(area, 0.025, 0.275, 1.6))
                    using (var scaled = new Bitmap(header, Math.Min(1600, header.Width), Math.Max(1, header.Height * Math.Min(1600, header.Width) / header.Width)))
                        visible = ShopVisible(scaled, engine);
                    if (GetForegroundWindow() != window) continue;
                    if (visible != shop) Console.WriteLine(Json.Serialize(new { shopOpen = visible }));
                    shop = visible;
                    if (shop) titles = new string[3];
                    if (GetForegroundWindow() == window && !titles.SequenceEqual(lastTitles))
                    {
                        activeOffer = null;
                        Console.WriteLine(Json.Serialize(new { titles }));
                        lastTitles = titles;
                        if (CountTitles(titles) >= 2)
                            activeOffer = new Offer { Window = window, Area = area, Count = titles.Length };
                    }
                    if (!shop && HudIcons.Ready)
                    {
                        int[] icons;
                        using (var hud = Capture(area, 0.765, 0.235, 1.15)) icons = HudIcons.Match(hud, area.Height);
                        if (GetForegroundWindow() != window) continue;
                        if (icons.Length > 0 && icons.SequenceEqual(lastIcons) && !icons.SequenceEqual(stableIcons))
                        {
                            stableIcons = icons;
                            Console.WriteLine(Json.Serialize(new { owned = icons }));
                        }
                        lastIcons = icons;
                    }
                    clock.Restart();
                }
            }
            catch (Exception) { Thread.Sleep(400); }
            Thread.Sleep(32);
        }
    }
}
