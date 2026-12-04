import java.io.*;
import java.nio.file.*;

/**
 * Patches {@code f.class} {@code run()V} so:
 *  - {@code invokestatic ModSpeed.adjustedDelay(Lf;I)I} -> {@code invokestatic ModFps.adjustedDelay(Lf;I)I}
 *  - {@code invokestatic tribes.a(I)V} -> {@code invokestatic ModFps.waitFrame(I)V}
 * Same stack signatures, zero offset shifts, idempotent.
 * Usage: java PatchFps.java <in f.class> <out f.class>
 */
public class PatchFps {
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
            if ("ModFps".equals(utf[i])) {
                Files.write(Paths.get(args[1]), in);
                System.out.println("f.class already patched for ModFps");
                return;
            }
        }

        int speedRef = 0, sleepRef = 0;
        for (int i = 1; i < cpCount; i++) {
            if (tag[i] == 10) {
                String clsName = utf[a[a[i]]];
                String mName = utf[a[b[i]]];
                String mDesc = utf[b[b[i]]];
                if ("ModSpeed".equals(clsName) && "adjustedDelay".equals(mName) && "(Lf;I)I".equals(mDesc)) speedRef = i;
                if ("tribes".equals(clsName) && "a".equals(mName) && "(I)V".equals(mDesc)) sleepRef = i;
            }
        }
        if (speedRef == 0 || sleepRef == 0) {
            throw new IllegalStateException("Missing refs: speedRef=" + speedRef + " sleepRef=" + sleepRef);
        }

        ByteArrayOutputStream cp = new ByteArrayOutputStream();
        DataOutputStream c = new DataOutputStream(cp);
        int clsUtf = cpCount, cls = cpCount + 1;
        int adjName = cpCount + 2, adjDesc = cpCount + 3, adjNat = cpCount + 4, adjRef = cpCount + 5;
        int waitName = cpCount + 6, waitDesc = cpCount + 7, waitNat = cpCount + 8, waitRef = cpCount + 9;
        c.writeByte(1); c.writeUTF("ModFps");
        c.writeByte(7); c.writeShort(clsUtf);
        c.writeByte(1); c.writeUTF("adjustedDelay");
        c.writeByte(1); c.writeUTF("(Lf;I)I");
        c.writeByte(12); c.writeShort(adjName); c.writeShort(adjDesc);
        c.writeByte(10); c.writeShort(cls); c.writeShort(adjNat);
        c.writeByte(1); c.writeUTF("waitFrame");
        c.writeByte(1); c.writeUTF("(I)V");
        c.writeByte(12); c.writeShort(waitName); c.writeShort(waitDesc);
        c.writeByte(10); c.writeShort(cls); c.writeShort(waitNat);

        byte[] rest = java.util.Arrays.copyOfRange(in, afterCp, in.length);
        // Locate run()V Code attribute in rest and patch only inside run()V
        int p = 2 + 2 + 2; // access, this, super
        int ifaces = ((rest[p] & 0xff) << 8) | (rest[p + 1] & 0xff);
        p += 2 + ifaces * 2;
        int fields = ((rest[p] & 0xff) << 8) | (rest[p + 1] & 0xff);
        p += 2;
        for (int i = 0; i < fields; i++) {
            p += 6;
            int ac = ((rest[p] & 0xff) << 8) | (rest[p + 1] & 0xff);
            p += 2;
            for (int k = 0; k < ac; k++) {
                int alen = ((rest[p + 2] & 0xff) << 24) | ((rest[p + 3] & 0xff) << 16) | ((rest[p + 4] & 0xff) << 8) | (rest[p + 5] & 0xff);
                p += 6 + alen;
            }
        }
        int methods = ((rest[p] & 0xff) << 8) | (rest[p + 1] & 0xff);
        p += 2;
        int patched = 0;
        for (int i = 0; i < methods; i++) {
            int nameIdx = ((rest[p + 2] & 0xff) << 8) | (rest[p + 3] & 0xff);
            int descIdx = ((rest[p + 4] & 0xff) << 8) | (rest[p + 5] & 0xff);
            boolean isRun = "run".equals(utf[nameIdx]) && "()V".equals(utf[descIdx]);
            int ac = ((rest[p + 6] & 0xff) << 8) | (rest[p + 7] & 0xff);
            p += 8;
            for (int k = 0; k < ac; k++) {
                int attrName = ((rest[p] & 0xff) << 8) | (rest[p + 1] & 0xff);
                int alen = ((rest[p + 2] & 0xff) << 24) | ((rest[p + 3] & 0xff) << 16) | ((rest[p + 4] & 0xff) << 8) | (rest[p + 5] & 0xff);
                if (isRun && "Code".equals(utf[attrName])) {
                    int codeLen = ((rest[p + 10] & 0xff) << 24) | ((rest[p + 11] & 0xff) << 16) | ((rest[p + 12] & 0xff) << 8) | (rest[p + 13] & 0xff);
                    int codeStart = p + 14;
                    int codeEnd = codeStart + codeLen;
                    for (int bIdx = codeStart; bIdx + 2 < codeEnd; bIdx++) {
                        if ((rest[bIdx] & 0xff) == 0xB8) { // invokestatic
                            int idx = ((rest[bIdx + 1] & 0xff) << 8) | (rest[bIdx + 2] & 0xff);
                            if (idx == speedRef) {
                                rest[bIdx + 1] = (byte) (adjRef >>> 8);
                                rest[bIdx + 2] = (byte) adjRef;
                                patched++;
                            } else if (idx == sleepRef) {
                                rest[bIdx + 1] = (byte) (waitRef >>> 8);
                                rest[bIdx + 2] = (byte) waitRef;
                                patched++;
                            }
                        }
                    }
                }
                p += 6 + alen;
            }
        }
        if (patched < 2) throw new IllegalStateException("Expected >=2 patched calls in run()V, got " + patched);

        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(in, 0, 8);
        out.write((cpCount + 10) >>> 8);
        out.write((cpCount + 10) & 0xff);
        out.write(in, 10, afterCp - 10);
        out.write(cp.toByteArray());
        out.write(rest);
        Files.write(Paths.get(args[1]), out.toByteArray());
        System.out.println("Patched f.class run()V (" + patched + " calls) -> ModFps");
    }
}
