import java.awt.*;
import java.awt.image.BufferedImage;
import java.io.*;
import java.nio.file.*;
import java.util.jar.*;
import javax.imageio.ImageIO;

/**
 * PNG renderer using the game's real tileset (/pd0, /pi0) and real animal sprites.
 * Generates:
 *  - matrix_5x6.png (all 5 biomes x 6 layouts)
 *  - matrix_habitat_overlay.png (same matrix with habitat colors & animal/base markers)
 *  - before_after.png (old generator style vs new MapGenerator)
 */
public final class MapRenderer {
    private static final int[] PD0_SIZES = {
        119, 1291, 162, 162, 2782, 144, 1069, 6903, 823, 1721, 5492,
        119, 1291, 1291, 1291, 162, 162, 162, 2782, 2782, 144, 1069, 1069,
        6903, 6903, 6903, 823, 1721, 42, 5492, 5492, 1810, 1810, 1810, 1810, 1810
    };
    private static short[][] fb = new short[11][];
    private static byte[][] fj = new byte[25][];
    private static BufferedImage[] pi0 = new BufferedImage[31];

    public static void loadAssets(Path jarPath) throws Exception {
        try (JarFile jf = new JarFile(jarPath.toFile())) {
            for (int i = 0; i <= 24; i++) {
                fj[i] = new byte[PD0_SIZES[i + 11]];
                if (i <= 10) fb[i] = new short[PD0_SIZES[i]];
            }
            try (DataInputStream dis = new DataInputStream(jf.getInputStream(jf.getEntry("pd0")))) {
                dis.readByte();
                int idx = 0;
                for (int i = 0; i <= 10; i++) {
                    for (int k = 0; k < PD0_SIZES[idx]; k++) fb[i][k] = dis.readShort();
                    idx++;
                }
                for (int i = 0; i <= 24; i++) {
                    for (int k = 0; k < PD0_SIZES[idx]; k++) fj[i][k] = dis.readByte();
                    idx++;
                }
            }
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            try (InputStream is = jf.getInputStream(jf.getEntry("pi0"))) {
                byte[] tmp = new byte[8192];
                int n;
                while ((n = is.read(tmp)) >= 0) baos.write(tmp, 0, n);
            }
            byte[] buf = baos.toByteArray();
            int pos = 0;
            for (int i = 0; i < 31 && pos < buf.length; i++) {
                int b0 = buf[pos++] & 0xFF;
                if (b0 == 255) break;
                int b1 = buf[pos++] & 0xFF;
                int len = (b0 << 8) | b1;
                if (i < 29) {
                    try (ByteArrayInputStream bais = new ByteArrayInputStream(buf, pos, len)) {
                        pi0[i] = ImageIO.read(bais);
                    } catch (Exception ignored) {}
                }
                pos += len;
            }
        }
    }

    private static void drawPiece(Graphics2D g, int spriteId, int px, int py) {
        if (spriteId == 0) return;
        int imgIdx = fj[20][spriteId] & 31;
        if (imgIdx >= 27 || pi0[imgIdx] == null) return;
        int sx = fj[21][spriteId] & 127;
        int sy = fj[22][spriteId] & 0xFF;
        int sw = fj[23][spriteId] & 0xFF;
        int sh = fj[24][spriteId] & 0xFF;
        if (sw <= 0 || sh <= 0) return;
        g.drawImage(pi0[imgIdx], px, py, px + sw, py + sh, sx, sy, sx + sw, sy + sh, null);
    }

    private static void drawTile(Graphics2D g, int tileId, int px, int py, int depth) {
        if (depth > 6 || tileId < 0 || tileId >= fb[9].length) return;
        int start = fb[9][tileId] & 8191;
        int bg = (fb[9][tileId] >>> 14) & 3;
        if (bg != 0) drawPiece(g, (bg - 1) * 3 + 1, px, py);
        int cnt = fj[16][tileId] & 63;
        for (int s = start; s < start + cnt; s++) {
            int piece = fb[10][s] & 8191;
            int xOff = ((fb[10][s] & 49152) >>> 14) << 7;
            int flag = (fb[10][s] & 8192) >>> 13;
            int dx = fj[18][s];
            int dy = fj[19][s];
            if (flag == 0) drawPiece(g, piece, px + dx + xOff, py + dy);
            else drawTile(g, piece, px + dx + xOff, py + dy, depth + 1);
        }
    }

    public static BufferedImage renderMap(GeneratedMap m, boolean withOverlay) {
        BufferedImage img = new BufferedImage(m.w * 22, m.h * 16, BufferedImage.TYPE_INT_ARGB);
        Graphics2D g = img.createGraphics();
        for (int y = 0; y < m.h; y++) {
            for (int x = 0; x < m.w; x++) {
                int t = m.tileAt(x, y);
                if (t >= 175) {
                    drawTile(g, 0, x * 22, y * 16, 0);
                    if (t >= 180) {
                        int idx = 34 + (t - 180);
                        int start = fb[0][idx];
                        int cnt = fj[0][idx] & 0xFF;
                        for (int k = start; k < start + cnt; k++) {
                            if (((fj[3][k] & 0xFF) >> 6) == 0) {
                                drawTile(g, fb[1][k] & 4095, x * 22 + fj[1][k], y * 16 + fj[2][k], 0);
                            }
                        }
                    } else {
                        drawTile(g, t, x * 22, y * 16, 0);
                    }
                } else {
                    drawTile(g, t, x * 22, y * 16, 0);
                }

                if (withOverlay) {
                    Color c = habitatColor(m.habitat[y][x]);
                    if (c != null) {
                        g.setColor(c);
                        g.fillRect(x * 22, y * 16, 22, 16);
                    }
                }
            }
        }

        // Draw bases
        g.setStroke(new BasicStroke(3f));
        for (int b = 0; b < m.baseX.length; b++) {
            g.setColor(b == 0 ? Color.CYAN : Color.RED);
            g.drawRect((m.baseX[b] - 2) * 22, (m.baseY[b] - 2) * 16, 5 * 22, 5 * 16);
        }

        // Draw animals (real sprite icon or clear marker)
        for (int[] a : m.animals) {
            int kind = a[0], ax = a[1], ay = a[2];
            int sheetIdx = (kind == 0) ? 22 : (kind == 1 ? 23 : 24);
            BufferedImage sp = pi0[sheetIdx];
            if (sp != null) {
                int fw = Math.min(24, sp.getWidth()), fh = Math.min(20, sp.getHeight());
                g.drawImage(sp, ax * 22 - 1, ay * 16 - 2, ax * 22 - 1 + fw, ay * 16 - 2 + fh, 0, 0, fw, fh, null);
            }
            if (withOverlay) {
                g.setColor(kind == 1 ? Color.RED : (kind == 0 ? Color.ORANGE : Color.YELLOW));
                g.drawOval(ax * 22 + 2, ay * 16 + 1, 18, 14);
            }
        }
        g.dispose();
        return img;
    }

    private static Color habitatColor(int hab) {
        switch (hab) {
            case HabitatTable.HAB_GRASS:       return new Color(80, 220, 80, 75);
            case HabitatTable.HAB_FOREST_EDGE: return new Color(0, 140, 60, 95);
            case HabitatTable.HAB_CLEARING:    return new Color(180, 255, 100, 95);
            case HabitatTable.HAB_SHORE:       return new Color(60, 180, 255, 95);
            case HabitatTable.HAB_OASIS:       return new Color(0, 255, 200, 110);
            case HabitatTable.HAB_ROCK:        return new Color(170, 170, 170, 90);
            case HabitatTable.HAB_SAND:        return new Color(240, 200, 60, 80);
            default:                           return null;
        }
    }

    public static void main(String[] args) throws Exception {
        Path jarPath = Paths.get(args[0]);
        Path outDir = Paths.get(args[1]);
        Files.createDirectories(outDir);
        loadAssets(jarPath);

        String[] biomeNames = {"Plain", "Desert", "BigLake", "Jungle", "Highland"};
        String[] layoutNames = {"Continent", "Archipelago", "CentralLake", "SplitRiver", "Valley", "Peninsula"};

        int cellW = 360, cellH = 264;
        BufferedImage mat = new BufferedImage(6 * cellW, 5 * cellH, BufferedImage.TYPE_INT_ARGB);
        BufferedImage ovMat = new BufferedImage(6 * cellW, 5 * cellH, BufferedImage.TYPE_INT_ARGB);
        Graphics2D mg = mat.createGraphics();
        Graphics2D og = ovMat.createGraphics();
        mg.setColor(new Color(20, 22, 26));
        mg.fillRect(0, 0, mat.getWidth(), mat.getHeight());
        og.setColor(new Color(20, 22, 26));
        og.fillRect(0, 0, ovMat.getWidth(), ovMat.getHeight());
        mg.setFont(new Font("SansSerif", Font.BOLD, 14));
        og.setFont(new Font("SansSerif", Font.BOLD, 14));

        for (int b = 0; b < 5; b++) {
            for (int l = 0; l < 6; l++) {
                GenParams gp = GenParams.fromShape(GenParams.SHAPE_64X64, b, l, 1, 1, 0, 4242 + b * 100 + l);
                GeneratedMap gm = MapGenerator.generate(gp);
                BufferedImage r1 = renderMap(gm, false);
                BufferedImage r2 = renderMap(gm, true);
                int x = l * cellW, y = b * cellH;
                mg.drawImage(r1, x + 6, y + 24, cellW - 12, cellH - 30, null);
                og.drawImage(r2, x + 6, y + 24, cellW - 12, cellH - 30, null);
                mg.setColor(Color.WHITE);
                mg.drawString(biomeNames[b] + " / " + layoutNames[l], x + 8, y + 17);
                og.setColor(Color.WHITE);
                og.drawString(biomeNames[b] + " / " + layoutNames[l] + " (animals=" + gm.animals.size() + ")", x + 8, y + 17);
            }
        }
        mg.dispose();
        og.dispose();
        ImageIO.write(mat, "PNG", outDir.resolve("matrix_5x6.png").toFile());
        ImageIO.write(ovMat, "PNG", outDir.resolve("matrix_habitat_overlay.png").toFile());

        // Render 2 full-res showcase maps (96x64 Plain/SplitRiver & 64x64 Desert/CentralLake)
        GeneratedMap show1 = MapGenerator.generate(GenParams.fromShape(GenParams.SHAPE_96X64, GenParams.BIOME_PLAIN, GenParams.LAYOUT_SPLIT_RIVER, 1, 1, 0, 7777));
        ImageIO.write(renderMap(show1, false), "PNG", outDir.resolve("showcase_96x64_plain_river.png").toFile());

        GeneratedMap show2 = MapGenerator.generate(GenParams.fromShape(GenParams.SHAPE_64X64, GenParams.BIOME_DESERT, GenParams.LAYOUT_CONTINENT, 1, 1, 0, 8888));
        ImageIO.write(renderMap(show2, false), "PNG", outDir.resolve("showcase_64x64_desert.png").toFile());

        // Render before_after.png (Old scattered generator style vs New MapGenerator)
        int[] baBiomes = {GenParams.BIOME_PLAIN, GenParams.BIOME_DESERT, GenParams.BIOME_JUNGLE};
        String[] baNames = {"Plain", "Desert", "Jungle"};
        BufferedImage ba = new BufferedImage(2 * 480, 3 * 360, BufferedImage.TYPE_INT_ARGB);
        Graphics2D bag = ba.createGraphics();
        bag.setColor(new Color(20, 22, 26));
        bag.fillRect(0, 0, ba.getWidth(), ba.getHeight());
        bag.setFont(new Font("SansSerif", Font.BOLD, 16));
        for (int i = 0; i < 3; i++) {
            GenParams gp = GenParams.fromShape(GenParams.SHAPE_64X64, baBiomes[i], GenParams.LAYOUT_CONTINENT, 1, 1, 0, 4242 + i * 100);
            GeneratedMap oldM = generateLegacyPreview(gp);
            GeneratedMap newM = MapGenerator.generate(gp);
            BufferedImage oldImg = renderMap(oldM, false);
            BufferedImage newImg = renderMap(newM, false);
            int y = i * 360;
            bag.drawImage(oldImg, 10, y + 30, 460, 320, null);
            bag.drawImage(newImg, 490, y + 30, 460, 320, null);
            bag.setColor(Color.WHITE);
            bag.drawString("OLD (" + baNames[i] + " - scattered tiles, no transitions/ecosystem)", 14, y + 22);
            bag.drawString("NEW (" + baNames[i] + " - seamless autotile + coherent ecosystem)", 494, y + 22);
        }
        bag.dispose();
        ImageIO.write(ba, "PNG", outDir.resolve("before_after.png").toFile());

        System.out.println("Rendered matrix_5x6.png, matrix_habitat_overlay.png, before_after.png, showcase_96x64_plain_river.png, showcase_64x64_desert.png");
    }

    private static GeneratedMap generateLegacyPreview(GenParams p) {
        GeneratedMap m = new GeneratedMap(p, 3);
        m.baseX[0] = 10; m.baseY[0] = 54; m.baseX[1] = 10; m.baseY[1] = 10; m.baseX[2] = 54; m.baseY[2] = 10;
        java.util.Random rng = new java.util.Random(p.seed);
        int[] t0 = {9, 10, 11, 12, 13, 14, 15, 16};
        int[] t2 = {64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75};
        int[] t3 = {142, 146, 147, 148, 149, 150, 151, 152};
        for (int y = 0; y < m.h; y++) {
            for (int x = 0; x < m.w; x++) {
                int r = rng.nextInt(100);
                if (p.biome == GenParams.BIOME_DESERT) {
                    m.terrain[y][x] = (byte) (r < 70 ? 3 : (r < 85 ? t0[rng.nextInt(t0.length)] : t2[rng.nextInt(t2.length)]));
                } else if (p.biome == GenParams.BIOME_JUNGLE) {
                    m.terrain[y][x] = (byte) (r < 55 ? 0 : (r < 85 ? t3[rng.nextInt(t3.length)] : t2[rng.nextInt(t2.length)]));
                } else {
                    m.terrain[y][x] = (byte) (r < 75 ? 0 : (r < 90 ? t0[rng.nextInt(t0.length)] : t3[rng.nextInt(t3.length)]));
                }
            }
        }
        for (int i = 0; i < 4; i++) {
            m.animals.add(new int[]{rng.nextBoolean() ? 2 : 0, 24 + rng.nextInt(17), 24 + rng.nextInt(17), i});
        }
        return m;
    }
}
