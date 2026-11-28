/**
 * Compile-only stub of the game's obfuscated canvas class {@code f} (never packaged into the jar).
 * Declares just the members referenced by mod sources; the real class has several same-named fields of different
 * types, so only the ones we need are listed here with their exact types.
 */
public class f {
    /** Loading flag: while true, the game does not update per-player unit/building counters. */
    boolean s;

    public short[][] modRes() {
        return null;
    }

    /** Collision layer c[y][x] (0 open, -124 tree, -125 boulder, -126 blocked, other values: objects). */
    public byte[][] modMap() {
        return null;
    }

    /** Spawns an animal (kind 0 boar, 1 tiger, 2 deer) on open land; returns its slot or -1. */
    public int modAnimalSpawn(int kind, int x, int y, int p) {
        return -1;
    }
}
