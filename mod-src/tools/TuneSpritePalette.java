import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.jar.JarFile;
import java.util.zip.CRC32;

/** Builds the game's tuned sprite packs without changing indexed pixels, alpha or frame coordinates. */
public final class TuneSpritePalette {
    public static void main(String[] args) throws Exception {
        if (args.length != 2) {
            throw new IllegalArgumentException("Usage: java TuneSpritePalette.java <base.jar> <output-directory>");
        }
        Path output = Path.of(args[1]);
        Files.createDirectories(output);
        try (JarFile jar = new JarFile(args[0])) {
            buildPack(jar, output, "pi0");
            buildPack(jar, output, "pi9");
        }
    }

    private static void buildPack(JarFile jar, Path output, String name) throws Exception {
        byte[] pack;
        try (var input = jar.getInputStream(jar.getJarEntry(name))) {
            pack = input.readAllBytes();
        }
        String hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(pack));
        String expected = name.equals("pi0")
                ? "79fd8dfcdf29e266659102422c7037f2946237a3c7e39820c28085f9730da7b9"
                : "d176cdd07f9f2f2267b272b33782bce08c0409eb03633374bea9e469457b3a43";
        if (!hash.equals(expected)) throw new IOException("Expected original sprite pack " + name + ", got " + hash);

        ByteBuffer bytes = ByteBuffer.wrap(pack);
        int position = 0;
        int sheet = 0;
        while ((pack[position] & 255) != 255) {
            int size = Short.toUnsignedInt(bytes.getShort(position));
            int png = position + 2;
            boolean terrain = name.equals("pi0") && (sheet == 4 || sheet == 7 || sheet == 8);
            boolean units = name.equals("pi0")
                    ? (sheet == 5 || sheet == 9 || sheet == 14 || sheet == 15 || (sheet >= 22 && sheet <= 24))
                    : sheet <= 5;
            if (terrain || units) tunePalette(bytes, png, size, terrain);
            position = png + size;
            sheet++;
        }
        Files.write(output.resolve(name), pack);
    }

    private static void tunePalette(ByteBuffer bytes, int png, int size, boolean terrain) throws IOException {
        if (bytes.getLong(png) != 0x89504e470d0a1a0aL) throw new IOException("Invalid sprite PNG");
        for (int chunk = png + 8; chunk + 12 <= png + size;) {
            int length = bytes.getInt(chunk);
            if (length < 0 || length > png + size - chunk - 12) throw new IOException("Invalid sprite PNG chunk");
            if (bytes.getInt(chunk + 4) == 0x504c5445) { // PLTE
                int start = chunk + 8;
                byte[] data = bytes.array();
                for (int p = start; p < start + length; p += 3) {
                    int r = data[p] & 255, g = data[p + 1] & 255, b = data[p + 2] & 255;
                    int color = terrain ? terrainColor(r, g, b) : unitColor(r, g, b);
                    data[p] = (byte) (color >>> 16);
                    data[p + 1] = (byte) (color >>> 8);
                    data[p + 2] = (byte) color;
                }
                CRC32 crc = new CRC32();
                crc.update(data, chunk + 4, length + 4);
                bytes.putInt(start + length, (int) crc.getValue());
                return;
            }
            chunk += length + 12;
        }
        throw new IOException("Expected indexed sprite PNG");
    }

    private static int terrainColor(int r, int g, int b) {
        if (b > r + 24 && b >= g - 12) {
            // Deep water stays blue. The lighter cyan strokes read as ripples along the shore.
            int light = Math.max(0, g - 96) / 3;
            return rgb(r + 8 + light, g + 12 + light, b + light / 2);
        }
        if (g > r + 14 && g > b + 14) {
            // Use one mapping for foreground leaves, shore pieces and the tiles beneath them.
            return rgb(r + Math.max(0, g - 120) / 9, (g * 9 + 5) / 10, b + 5 + g / 14);
        }
        return rgb(r, g, b);
    }

    private static int unitColor(int r, int g, int b) {
        int luminance = (54 * r + 183 * g + 19 * b) / 256;
        // Separate the outlines and lit surfaces while applying the same shift to
        // all channels, so each clan keeps its original clothing hue.
        int delta = luminance < 55 ? -luminance / 7 : Math.min(22, (luminance - 55) / 4);
        return rgb(r + delta, g + delta, b + delta);
    }

    private static int rgb(int r, int g, int b) {
        return (clamp(r) << 16) | (clamp(g) << 8) | clamp(b);
    }

    private static int clamp(int value) {
        return Math.max(0, Math.min(255, value));
    }
}
