using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.Linq;
using System.Runtime.InteropServices;

// The client supplies monochrome alpha masks. Compare shapes rather than the
// tint, which changes with rarity. The template set is read once per scan.
internal static class HudIcons
{
    private static readonly Dictionary<int, ulong[]> Icons = new Dictionary<int, ulong[]>();
    internal static bool Ready { get { lock (Icons) return Icons.Count > 0; } }

    private static int[] Integral(Bitmap source, bool template)
    {
        int w = source.Width, h = source.Height;
        var sums = new int[(w + 1) * (h + 1)];
        var data = source.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
        var pixels = new byte[data.Stride * h];
        Marshal.Copy(data.Scan0, pixels, 0, pixels.Length);
        source.UnlockBits(data);
        for (int y = 0; y < h; y++)
        {
            int running = 0;
            for (int x = 0; x < w; x++)
            {
                int p = y * data.Stride + 4 * x;
                if (template ? pixels[p + 3] >= 120 : pixels[p + 1] >= 140 && (pixels[p] >= 120 || pixels[p + 2] >= 140)) running++;
                int index = y * (w + 1) + x + 1;
                sums[index + w + 1] = sums[index] + running;
            }
        }
        return sums;
    }

    private static int Sum(int[] sums, int stride, int x, int y, int w, int h)
    {
        int top = y * stride + x, bottom = top + h * stride;
        return sums[bottom + w] - sums[bottom] - sums[top + w] + sums[top];
    }

    private static void Describe(int[] sums, int stride, int x, int y, int size, ulong[] bits)
    {
        for (int i = 0; i < 4; i++) bits[i] = 0;
        for (int row = 0; row < 16; row++)
        for (int col = 0; col < 16; col++)
        {
            int left = col * size / 16, top = row * size / 16;
            int w = (col + 1) * size / 16 - left, h = (row + 1) * size / 16 - top;
            if (Sum(sums, stride, x + left, y + top, w, h) * 2 >= w * h)
                bits[row / 4] |= 1UL << (row % 4 * 16 + col);
        }
    }

    private static int BitCount(ulong bits)
    {
        bits -= (bits >> 1) & 0x5555555555555555UL;
        bits = (bits & 0x3333333333333333UL) + ((bits >> 2) & 0x3333333333333333UL);
        return (int)((((bits + (bits >> 4)) & 0x0f0f0f0f0f0f0f0fUL) * 0x0101010101010101UL) >> 56);
    }

    internal static void Add(int id, Bitmap icon)
    {
        if (icon.Width != icon.Height || icon.Width < 16 || icon.Width > 256) return;
        var bits = new ulong[4];
        Describe(Integral(icon, true), icon.Width + 1, 0, 0, icon.Width, bits);
        int area = bits.Sum(value => BitCount(value));
        if (area < 20 || area > 210) return;
        lock (Icons) Icons[id] = bits;
    }

    private class Hit
    {
        public int Id, X, Y, Error;
    }

    internal static int[] Match(Bitmap hud, int height)
    {
        KeyValuePair<int, ulong[]>[] templates;
        lock (Icons) templates = Icons.ToArray();
        var hits = new List<Hit>();
        var bits = new ulong[4];
        double scale = Math.Min(1, 1080.0 / height);
        using (var image = new Bitmap(hud, (int)(hud.Width * scale), (int)(hud.Height * scale)))
        {
            int stride = image.Width + 1;
            var sums = Integral(image, false);
            // Solid highlights and text are rejected before comparing shapes.
            for (int size = 16; size <= 42; size += 2)
            for (int y = 2; y + size + 2 <= image.Height; y += 2)
            for (int x = 2; x + size + 2 <= image.Width; x += 2)
            {
                int area = Sum(sums, stride, x, y, size, size);
                if (area < size * size / 9 || area > size * size * 2 / 3) continue;
                if (Sum(sums, stride, x - 2, y - 2, size + 4, size + 4) - area > size) continue;
                if (Sum(sums, stride, x + size / 4, y + size / 4, size / 2, size / 2) < size) continue;
                Describe(sums, stride, x, y, size, bits);
                int best = 40, second = 256, id = 0;
                foreach (var entry in templates)
                {
                    int distance = 0;
                    for (int i = 0; i < 4 && distance <= best + 6; i++) distance += BitCount(entry.Value[i] ^ bits[i]);
                    if (distance < best)
                    {
                        second = best;
                        best = distance;
                        id = entry.Key;
                    }
                    else if (distance < second) second = distance;
                }
                if (id != 0 && second - best >= 5)
                    hits.Add(new Hit { Id = id, X = x + size / 2, Y = y + size / 2, Error = best });
            }
        }
        var accepted = new List<Hit>();
        foreach (var hit in hits.OrderBy(item => item.Error))
        {
            if (accepted.Any(old => old.Id == hit.Id || (Math.Abs(old.X - hit.X) < 16 && Math.Abs(old.Y - hit.Y) < 16))) continue;
            accepted.Add(hit);
        }
        return accepted.OrderBy(hit => hit.X).ThenBy(hit => hit.Y).Take(8).Select(hit => hit.Id).ToArray();
    }

    internal static void Test(string path)
    {
        using (var source = new Bitmap(path))
        using (var hud = new Bitmap(960, 250))
        using (var graphics = Graphics.FromImage(hud))
        {
            Add(1029, source);
            graphics.Clear(Color.Black);
            graphics.DrawImage(source, 400, 60, 28, 28);
            var ids = Match(hud, 1080);
            if (!ids.SequenceEqual(new[] { 1029 })) throw new InvalidOperationException("HUD icon mismatch");
            Console.WriteLine("HUD icon passed");
        }
    }
}
