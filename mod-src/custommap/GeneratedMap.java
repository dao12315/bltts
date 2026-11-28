import java.util.ArrayList;
import java.util.List;

/**
 * Pure output of MapGenerator.generate(GenParams) with no game-runtime dependencies.
 */
public final class GeneratedMap {
    public final int w;
    public final int h;
    public final GenParams params;
    public final byte[][] terrain;   // [h][w] unsigned tile IDs 0..255
    public final byte[][] overlay;   // [h][w] 0=walkable, -124=tree, -125=boulder, -126=impassable
    public final byte[][] habitat;   // [h][w] HabitatTable.HAB_*
    public final int[] baseX;        // [0]=player, [1..n]=enemies
    public final int[] baseY;
    public final List<int[]> deposits = new ArrayList<int[]>(); // {kind 1..5, x, y, amount}
    public final List<int[]> animals = new ArrayList<int[]>();  // {kind 0..2, x, y, herdId}
    public int grazingMeadows;

    public GeneratedMap(GenParams p, int numFactions) {
        this.params = p;
        this.w = p.width;
        this.h = p.height;
        this.terrain = new byte[h][w];
        this.overlay = new byte[h][w];
        this.habitat = new byte[h][w];
        this.baseX = new int[numFactions];
        this.baseY = new int[numFactions];
    }

    public int tileAt(int x, int y) {
        return terrain[y][x] & 0xFF;
    }
}
