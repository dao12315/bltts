import java.io.*;
import java.nio.file.*;

/**
 * Patches the game's CustomMapGen.class (bytecode only, no source) so random maps use the generator in mod-src:
 *  - both calls {@code invokespecial CustomMapGen.generateTerrain(...)} become
 *    {@code invokestatic CustomMapTerrain.generate(CustomMapGen, ...)} (same stack effect: the receiver becomes the
 *    first argument), and
 *  - generateTerrain itself becomes public, so CustomMapTerrain can still rebuild maps saved with the old generator.
 * The constant pool only grows at its end, so no existing index moves. Already patched input is copied unchanged.
 * Usage: java PatchMapGen.java <in CustomMapGen.class> <out CustomMapGen.class>
 */
public class PatchMapGen {
    static final String OLD_NAME = "generateTerrain";
    static final String OLD_DESC = "(LCustomMapConfig;[[B[[BIIII[I[ILf;Z)V";
    static final String NEW_CLASS = "CustomMapTerrain";
    static final String NEW_NAME = "generate";
    static final String NEW_DESC = "(LCustomMapGen;LCustomMapConfig;[[B[[BIIII[I[ILf;Z)V";

    static byte[] in;

    static int u1(int p) { return in[p] & 0xff; }
    static int u2(int p) { return (u1(p) << 8) | u1(p + 1); }
    static int s4(int p) { return (u2(p) << 16) | u2(p + 2); }

    public static void main(String[] args) throws Exception {
        in = Files.readAllBytes(Paths.get(args[0]));
        if (s4(0) != 0xCAFEBABE) throw new IllegalStateException("not a class file");
        int cpCount = u2(8);
        int[] tag = new int[cpCount];
        int[] a = new int[cpCount];
        int[] b = new int[cpCount];
        String[] utf = new String[cpCount];
        int pos = 10;
        for (int i = 1; i < cpCount; i++) {
            int t = u1(pos);
            tag[i] = t;
            switch (t) {
                case 1: {
                    int len = u2(pos + 1);
                    utf[i] = new String(in, pos + 3, len, "UTF-8");
                    pos += 3 + len;
                    break;
                }
                case 7: case 8: case 16: case 19: case 20: a[i] = u2(pos + 1); pos += 3; break;
                case 15: pos += 4; break;
                case 9: case 10: case 11: case 12: a[i] = u2(pos + 1); b[i] = u2(pos + 3); pos += 5; break;
                case 3: case 4: case 17: case 18: pos += 5; break;
                case 5: case 6: pos += 9; i++; break;
                default: throw new IllegalStateException("unknown cp tag " + t + " at " + i);
            }
        }
        int afterCp = pos;
        for (int i = 1; i < cpCount; i++) {
            if (NEW_CLASS.equals(utf[i])) {
                Files.write(Paths.get(args[1]), in);
                System.out.println("CustomMapGen already patched");
                return;
            }
        }
        int thisClass = u2(afterCp + 2);
        if (!"CustomMapGen".equals(utf[a[thisClass]])) throw new IllegalStateException("not CustomMapGen");
        int oldRef = 0;
        for (int i = 1; i < cpCount; i++) {
            if (tag[i] == 10 && a[i] == thisClass && OLD_NAME.equals(utf[a[b[i]]]) && OLD_DESC.equals(utf[b[b[i]]])) oldRef = i;
        }
        if (oldRef == 0) throw new IllegalStateException("no Methodref to " + OLD_NAME + OLD_DESC);

        // New constants appended after the last one.
        ByteArrayOutputStream cp = new ByteArrayOutputStream();
        DataOutputStream c = new DataOutputStream(cp);
        int clsUtf = cpCount, cls = cpCount + 1, nameUtf = cpCount + 2, descUtf = cpCount + 3, nat = cpCount + 4, ref = cpCount + 5;
        c.writeByte(1); c.writeUTF(NEW_CLASS);
        c.writeByte(7); c.writeShort(clsUtf);
        c.writeByte(1); c.writeUTF(NEW_NAME);
        c.writeByte(1); c.writeUTF(NEW_DESC);
        c.writeByte(12); c.writeShort(nameUtf); c.writeShort(descUtf);
        c.writeByte(10); c.writeShort(cls); c.writeShort(nat);

        byte[] rest = java.util.Arrays.copyOfRange(in, afterCp, in.length);
        int p = afterCp + 6;
        p += 2 + 2 * u2(p);                       // interfaces
        p = skipMembers(p, utf, null, null);      // fields
        int[] counts = new int[2];
        skipMembers(p, utf, rest, new int[]{afterCp, oldRef, ref}, counts);
        if (counts[0] != 1 || counts[1] != 2) {
            throw new IllegalStateException("unexpected shape: methods made public=" + counts[0] + ", calls redirected=" + counts[1]);
        }

        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(in, 0, 8);
        out.write((cpCount + 6) >> 8);
        out.write((cpCount + 6) & 0xff);
        out.write(in, 10, afterCp - 10);
        out.write(cp.toByteArray());
        out.write(rest);
        Files.write(Paths.get(args[1]), out.toByteArray());
        System.out.println("patched CustomMapGen: generateTerrain public, 2 calls -> CustomMapTerrain.generate");
    }

    static int skipMembers(int p, String[] utf, byte[] rest, int[] patch) {
        return skipMembers(p, utf, rest, patch, new int[2]);
    }

    /** Walks fields or methods from p; when rest/patch are given, edits generateTerrain's flags and the call sites. */
    static int skipMembers(int p, String[] utf, byte[] rest, int[] patch, int[] counts) {
        int n = u2(p);
        p += 2;
        for (int m = 0; m < n; m++) {
            int flagsAt = p;
            String name = utf[u2(p + 2)];
            int attrs = u2(p + 6);
            p += 8;
            if (rest != null && OLD_NAME.equals(name)) {
                int flags = (u2(flagsAt) & ~0x0006) | 0x0001; // private/protected -> public
                rest[flagsAt - patch[0]] = (byte) (flags >> 8);
                rest[flagsAt - patch[0] + 1] = (byte) flags;
                counts[0]++;
            }
            for (int k = 0; k < attrs; k++) {
                String an = utf[u2(p)];
                int len = s4(p + 2);
                if (rest != null && "Code".equals(an)) counts[1] += redirect(p + 6, rest, patch);
                p += 6 + len;
            }
        }
        return p;
    }

    /** Decodes the bytecode of one Code attribute and rewrites invokespecial #oldRef to invokestatic #newRef. */
    static int redirect(int codeAttr, byte[] rest, int[] patch) {
        int len = s4(codeAttr + 4);
        int start = codeAttr + 8, pc = 0, hits = 0;
        while (pc < len) {
            int at = start + pc;
            int op = u1(at);
            if (op == 0xb7 && u2(at + 1) == patch[1]) {
                rest[at - patch[0]] = (byte) 0xb8;
                rest[at - patch[0] + 1] = (byte) (patch[2] >> 8);
                rest[at - patch[0] + 2] = (byte) patch[2];
                hits++;
            }
            pc += length(op, start, pc);
        }
        if (pc != len) throw new IllegalStateException("bytecode walk overran the code");
        return hits;
    }

    static int length(int op, int start, int pc) {
        if (op == 0xaa || op == 0xab) {
            int p = pc + 1 + ((4 - ((pc + 1) % 4)) % 4);
            if (op == 0xaa) {
                int low = s4(start + p + 4), high = s4(start + p + 8);
                return p + 12 + 4 * (high - low + 1) - pc;
            }
            return p + 8 + 8 * s4(start + p + 4) - pc;
        }
        if (op == 0xc4) return u1(start + pc + 1) == 0x84 ? 6 : 4;
        if (op == 0x10 || op == 0x12 || (op >= 0x15 && op <= 0x19) || (op >= 0x36 && op <= 0x3a) || op == 0xa9 || op == 0xbc) return 2;
        if (op == 0x11 || op == 0x13 || op == 0x14 || op == 0x84 || (op >= 0x99 && op <= 0xa8) || (op >= 0xb2 && op <= 0xb8)
            || op == 0xbb || op == 0xbd || op == 0xc0 || op == 0xc1 || op == 0xc6 || op == 0xc7) return 3;
        if (op == 0xc5) return 4;
        if (op == 0xb9 || op == 0xba || op == 0xc8 || op == 0xc9) return 5;
        if (op <= 0xc3) return 1;
        throw new IllegalStateException("unknown opcode " + op + " at " + pc);
    }
}
