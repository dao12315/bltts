import java.io.*;
import java.nio.file.*;

/**
 * Patches {@code f.class} (major 46) to:
 *  1) Add {@code pointerPressed(II)V}, {@code pointerDragged(II)V}, {@code pointerReleased(II)V} -> {@code ModTouch}
 *  2) Rename {@code paint(Graphics)} -> {@code origPaint(Graphics)} and add {@code paint(Graphics)} -> {@code ModTouch.paint}
 * Idempotent: skips if {@code ModTouch} is already in the constant pool.
 * Usage: java PatchTouch.java <in f.class> <out f.class>
 */
public class PatchTouch {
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
        boolean hasOrigPaint = false;
        boolean hasModTouch = false;
        for (int i = 1; i < cpCount; i++) {
            if ("origPaint".equals(utf[i])) hasOrigPaint = true;
            if ("ModTouch".equals(utf[i])) hasModTouch = true;
        }
        if (hasOrigPaint && hasModTouch) {
            Files.write(Paths.get(args[1]), in);
            System.out.println("f.class already patched for ModTouch + origPaint");
            return;
        }
        int codeUtf = 0;
        for (int i = 1; i < cpCount; i++) {
            if ("Code".equals(utf[i])) { codeUtf = i; break; }
        }
        if (codeUtf == 0) throw new IllegalStateException("No Code UTF8 in f.class");

        ByteArrayOutputStream cp = new ByteArrayOutputStream();
        DataOutputStream c = new DataOutputStream(cp);
        int clsUtf = cpCount;        c.writeByte(1);  c.writeUTF("ModTouch");
        int clsIdx = cpCount + 1;    c.writeByte(7);  c.writeShort(clsUtf);
        int pDesc = cpCount + 2;     c.writeByte(1);  c.writeUTF("(II)V");
        int tDesc = cpCount + 3;     c.writeByte(1);  c.writeUTF("(Lf;II)V");
        int origPaintUtf = cpCount + 4; c.writeByte(1); c.writeUTF("origPaint");
        int paintUtf = cpCount + 5;     c.writeByte(1); c.writeUTF("paint");
        int paintDesc = cpCount + 6;    c.writeByte(1); c.writeUTF("(Ljavax/microedition/lcdui/Graphics;)V");
        int modPaintDesc = cpCount + 7; c.writeByte(1); c.writeUTF("(Lf;Ljavax/microedition/lcdui/Graphics;)V");
        int modPaintNat = cpCount + 8;  c.writeByte(12); c.writeShort(paintUtf); c.writeShort(modPaintDesc);
        int modPaintRef = cpCount + 9;  c.writeByte(10); c.writeShort(clsIdx); c.writeShort(modPaintNat);

        String[] mNames = {"pointerPressed", "pointerDragged", "pointerReleased"};
        int[] nameIdx = new int[3];
        int[] refIdx = new int[3];
        int nextCp = cpCount + 10;
        for (int i = 0; i < 3; i++) {
            nameIdx[i] = nextCp++;   c.writeByte(1);  c.writeUTF(mNames[i]);
            int nat = nextCp++;      c.writeByte(12); c.writeShort(nameIdx[i]); c.writeShort(tDesc);
            refIdx[i] = nextCp++;    c.writeByte(10); c.writeShort(clsIdx);    c.writeShort(nat);
        }

        byte[] rest = java.util.Arrays.copyOfRange(in, afterCp, in.length);
        int p = 2 + 2 + 2;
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
        int methodsCountPos = p;
        int methods = ((rest[p] & 0xff) << 8) | (rest[p + 1] & 0xff);
        p += 2;
        boolean renamedPaint = false;
        for (int i = 0; i < methods; i++) {
            int nameI = ((rest[p + 2] & 0xff) << 8) | (rest[p + 3] & 0xff);
            int descI = ((rest[p + 4] & 0xff) << 8) | (rest[p + 5] & 0xff);
            if ("paint".equals(utf[nameI]) && "(Ljavax/microedition/lcdui/Graphics;)V".equals(utf[descI])) {
                rest[p] = 0x00;
                rest[p + 1] = 0x01; // public
                rest[p + 2] = (byte) (origPaintUtf >>> 8);
                rest[p + 3] = (byte) origPaintUtf;
                renamedPaint = true;
            }
            int ac = ((rest[p + 6] & 0xff) << 8) | (rest[p + 7] & 0xff);
            p += 8;
            for (int k = 0; k < ac; k++) {
                int alen = ((rest[p + 2] & 0xff) << 24) | ((rest[p + 3] & 0xff) << 16) | ((rest[p + 4] & 0xff) << 8) | (rest[p + 5] & 0xff);
                p += 6 + alen;
            }
        }
        if (!renamedPaint) throw new IllegalStateException("Could not find paint(Graphics)V in f.class");
        int classAttrsStart = p;

        // Build missing pointer methods + paint(Graphics) wrapper
        ByteArrayOutputStream newMethods = new ByteArrayOutputStream();
        DataOutputStream nm = new DataOutputStream(newMethods);
        int added = 0;
        if (!hasModTouch) {
            for (int i = 0; i < 3; i++) {
                nm.writeShort(0x0004); // protected
                nm.writeShort(nameIdx[i]);
                nm.writeShort(pDesc);
                nm.writeShort(1); // 1 attribute: Code
                nm.writeShort(codeUtf);
                nm.writeInt(19);
                nm.writeShort(3);
                nm.writeShort(3);
                nm.writeInt(7);
                nm.writeByte(0x2A); // aload_0
                nm.writeByte(0x1B); // iload_1
                nm.writeByte(0x1C); // iload_2
                nm.writeByte(0xB8); // invokestatic
                nm.writeShort(refIdx[i]);
                nm.writeByte(0xB1); // return
                nm.writeShort(0);
                nm.writeShort(0);
                added++;
            }
        }
        // protected final void paint(Graphics g) { ModTouch.paint(this, g); }
        nm.writeShort(0x0014); // protected final
        nm.writeShort(paintUtf);
        nm.writeShort(paintDesc);
        nm.writeShort(1);
        nm.writeShort(codeUtf);
        nm.writeInt(18); // 2+2+4+6+2+2
        nm.writeShort(2);
        nm.writeShort(2);
        nm.writeInt(6);
        nm.writeByte(0x2A); // aload_0
        nm.writeByte(0x2B); // aload_1
        nm.writeByte(0xB8); // invokestatic ModTouch.paint
        nm.writeShort(modPaintRef);
        nm.writeByte(0xB1); // return
        nm.writeShort(0);
        nm.writeShort(0);
        added++;

        int newMethodsCount = methods + added;
        rest[methodsCountPos] = (byte) (newMethodsCount >>> 8);
        rest[methodsCountPos + 1] = (byte) newMethodsCount;

        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(in, 0, 8);
        out.write(nextCp >>> 8);
        out.write(nextCp & 0xff);
        out.write(in, 10, afterCp - 10);
        out.write(cp.toByteArray());
        out.write(rest, 0, classAttrsStart);
        out.write(newMethods.toByteArray());
        out.write(rest, classAttrsStart, rest.length - classAttrsStart);
        Files.write(Paths.get(args[1]), out.toByteArray());
        System.out.println("Patched f.class (+3 pointer methods + paint wrapper) -> ModTouch");
    }
}
