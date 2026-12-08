import java.io.*;
import java.nio.file.*;
import java.util.*;

/**
 * Patches {@code d.class}, {@code e.class}, {@code f.class}, {@code TextLayout.class}, and
 * {@code MenuViewport.class} to delegate hardcoded 240x320 screen dimensions to {@code ModScreen}.
 * Every instruction patch swaps a 3-byte opcode (sipush/invoke/putfield) in-place with a 3-byte
 * {@code invokestatic ModScreen.<fn>}, preserving all jump offsets and StackMap tables verbatim.
 * Idempotent: safe to re-run repeatedly on already-patched class files.
 *
 * Usage: java PatchScreen.java <workDir> <outDir>
 */
public class PatchScreen {
    private static final String GFX = "Ljavax/microedition/lcdui/Graphics;";
    private static final String IMG = "Ljavax/microedition/lcdui/Image;";
    private static final String CANVAS = "Ljavax/microedition/lcdui/Canvas;";

    static final class ClassFile {
        int minor, major;
        int access, thisCls, superCls;
        int[] interfaces;
        final List<CpEntry> cp = new ArrayList<CpEntry>(); // 1-based via index 0 = null
        byte[] afterHeaderToMethods; // unused raw approach; we parse cleanly:
        int fieldsCount;
        final List<byte[]> fields = new ArrayList<byte[]>();
        final List<MethodInfo> methods = new ArrayList<MethodInfo>();
        byte[] classAttrs;

        static final class CpEntry {
            int tag;
            String utf;
            int a, b;
            byte[] raw; // for int/float/long/double/methodhandle etc.
            CpEntry(int tag) { this.tag = tag; }
        }

        static final class Attr {
            int nameIdx;
            byte[] data;
        }

        static final class MethodInfo {
            int access, nameIdx, descIdx;
            final List<Attr> attrs = new ArrayList<Attr>();
        }

        static ClassFile parse(Path path) throws IOException {
            byte[] data = Files.readAllBytes(path);
            DataInputStream in = new DataInputStream(new ByteArrayInputStream(data));
            if (in.readInt() != 0xCAFEBABE) throw new IllegalStateException("Not a class: " + path);
            ClassFile cf = new ClassFile();
            cf.minor = in.readUnsignedShort();
            cf.major = in.readUnsignedShort();
            int cpCount = in.readUnsignedShort();
            cf.cp.add(null);
            for (int i = 1; i < cpCount; i++) {
                int tag = in.readUnsignedByte();
                CpEntry e = new CpEntry(tag);
                switch (tag) {
                    case 1:
                        e.utf = in.readUTF();
                        break;
                    case 7: case 8: case 16: case 19: case 20:
                        e.a = in.readUnsignedShort();
                        break;
                    case 15:
                        e.raw = new byte[3];
                        in.readFully(e.raw);
                        break;
                    case 9: case 10: case 11: case 12:
                        e.a = in.readUnsignedShort();
                        e.b = in.readUnsignedShort();
                        break;
                    case 3: case 4: case 17: case 18:
                        e.raw = new byte[4];
                        in.readFully(e.raw);
                        break;
                    case 5: case 6:
                        e.raw = new byte[8];
                        in.readFully(e.raw);
                        cf.cp.add(e);
                        cf.cp.add(null);
                        i++;
                        continue;
                    default:
                        throw new IllegalStateException("Unsupported CP tag " + tag + " in " + path);
                }
                cf.cp.add(e);
            }
            cf.access = in.readUnsignedShort();
            cf.thisCls = in.readUnsignedShort();
            cf.superCls = in.readUnsignedShort();
            int ic = in.readUnsignedShort();
            cf.interfaces = new int[ic];
            for (int i = 0; i < ic; i++) cf.interfaces[i] = in.readUnsignedShort();

            int fc = in.readUnsignedShort();
            for (int i = 0; i < fc; i++) {
                ByteArrayOutputStream fbos = new ByteArrayOutputStream();
                DataOutputStream fdos = new DataOutputStream(fbos);
                fdos.writeShort(in.readUnsignedShort());
                fdos.writeShort(in.readUnsignedShort());
                fdos.writeShort(in.readUnsignedShort());
                int ac = in.readUnsignedShort();
                fdos.writeShort(ac);
                for (int k = 0; k < ac; k++) {
                    fdos.writeShort(in.readUnsignedShort());
                    int alen = in.readInt();
                    fdos.writeInt(alen);
                    byte[] ab = new byte[alen];
                    in.readFully(ab);
                    fdos.write(ab);
                }
                cf.fields.add(fbos.toByteArray());
            }

            int mc = in.readUnsignedShort();
            for (int i = 0; i < mc; i++) {
                MethodInfo m = new MethodInfo();
                m.access = in.readUnsignedShort();
                m.nameIdx = in.readUnsignedShort();
                m.descIdx = in.readUnsignedShort();
                int ac = in.readUnsignedShort();
                for (int k = 0; k < ac; k++) {
                    Attr attr = new Attr();
                    attr.nameIdx = in.readUnsignedShort();
                    int alen = in.readInt();
                    attr.data = new byte[alen];
                    in.readFully(attr.data);
                    m.attrs.add(attr);
                }
                cf.methods.add(m);
            }
            ByteArrayOutputStream rest = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while ((n = in.read(buf)) >= 0) rest.write(buf, 0, n);
            cf.classAttrs = rest.toByteArray();
            return cf;
        }

        byte[] toBytes() throws IOException {
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            DataOutputStream out = new DataOutputStream(bos);
            out.writeInt(0xCAFEBABE);
            out.writeShort(minor);
            out.writeShort(major);
            out.writeShort(cp.size());
            for (int i = 1; i < cp.size(); i++) {
                CpEntry e = cp.get(i);
                if (e == null) continue;
                out.writeByte(e.tag);
                switch (e.tag) {
                    case 1: out.writeUTF(e.utf); break;
                    case 7: case 8: case 16: case 19: case 20: out.writeShort(e.a); break;
                    case 9: case 10: case 11: case 12: out.writeShort(e.a); out.writeShort(e.b); break;
                    case 5: case 6: out.write(e.raw); i++; break;
                    default: out.write(e.raw); break;
                }
            }
            out.writeShort(access);
            out.writeShort(thisCls);
            out.writeShort(superCls);
            out.writeShort(interfaces.length);
            for (int iface : interfaces) out.writeShort(iface);
            out.writeShort(fields.size());
            for (byte[] fbytes : fields) out.write(fbytes);
            out.writeShort(methods.size());
            for (MethodInfo m : methods) {
                out.writeShort(m.access);
                out.writeShort(m.nameIdx);
                out.writeShort(m.descIdx);
                out.writeShort(m.attrs.size());
                for (Attr a : m.attrs) {
                    out.writeShort(a.nameIdx);
                    out.writeInt(a.data.length);
                    out.write(a.data);
                }
            }
            out.write(classAttrs);
            return bos.toByteArray();
        }

        String utf(int idx) {
            CpEntry e = cp.get(idx);
            return e != null && e.tag == 1 ? e.utf : null;
        }

        int ensureUtf8(String s) {
            for (int i = 1; i < cp.size(); i++) {
                CpEntry e = cp.get(i);
                if (e != null && e.tag == 1 && s.equals(e.utf)) return i;
            }
            CpEntry e = new CpEntry(1);
            e.utf = s;
            cp.add(e);
            return cp.size() - 1;
        }

        int ensureClass(String internalName) {
            int u = ensureUtf8(internalName);
            for (int i = 1; i < cp.size(); i++) {
                CpEntry e = cp.get(i);
                if (e != null && e.tag == 7 && e.a == u) return i;
            }
            CpEntry e = new CpEntry(7);
            e.a = u;
            cp.add(e);
            return cp.size() - 1;
        }

        int ensureNat(String name, String desc) {
            int nu = ensureUtf8(name);
            int du = ensureUtf8(desc);
            for (int i = 1; i < cp.size(); i++) {
                CpEntry e = cp.get(i);
                if (e != null && e.tag == 12 && e.a == nu && e.b == du) return i;
            }
            CpEntry e = new CpEntry(12);
            e.a = nu;
            e.b = du;
            cp.add(e);
            return cp.size() - 1;
        }

        int ensureMethodref(String owner, String name, String desc) {
            int c = ensureClass(owner);
            int nat = ensureNat(name, desc);
            for (int i = 1; i < cp.size(); i++) {
                CpEntry e = cp.get(i);
                if (e != null && e.tag == 10 && e.a == c && e.b == nat) return i;
            }
            CpEntry e = new CpEntry(10);
            e.a = c;
            e.b = nat;
            cp.add(e);
            return cp.size() - 1;
        }

        int findFieldref(String owner, String name, String desc) {
            for (int i = 1; i < cp.size(); i++) {
                CpEntry e = cp.get(i);
                if (e != null && e.tag == 9) {
                    CpEntry ce = cp.get(e.a);
                    CpEntry ne = cp.get(e.b);
                    if (ce != null && ne != null && owner.equals(utf(ce.a)) && name.equals(utf(ne.a)) && desc.equals(utf(ne.b))) {
                        return i;
                    }
                }
            }
            throw new IllegalStateException("Missing fieldref " + owner + "." + name + ":" + desc);
        }

        int findMethodref(String owner, String name, String desc) {
            for (int i = 1; i < cp.size(); i++) {
                CpEntry e = cp.get(i);
                if (e != null && e.tag == 10) {
                    CpEntry ce = cp.get(e.a);
                    CpEntry ne = cp.get(e.b);
                    if (ce != null && ne != null && owner.equals(utf(ce.a)) && name.equals(utf(ne.a)) && desc.equals(utf(ne.b))) {
                        return i;
                    }
                }
            }
            throw new IllegalStateException("Missing methodref " + owner + "." + name + desc);
        }

        boolean hasMethod(String name, String desc) {
            for (MethodInfo m : methods) {
                if (name.equals(utf(m.nameIdx)) && desc.equals(utf(m.descIdx))) return true;
            }
            return false;
        }

        void addMethod(int acc, String name, String desc, int maxStack, int maxLocals, byte[] bytecode) {
            if (hasMethod(name, desc)) return;
            MethodInfo m = new MethodInfo();
            m.access = acc;
            m.nameIdx = ensureUtf8(name);
            m.descIdx = ensureUtf8(desc);
            Attr code = new Attr();
            code.nameIdx = ensureUtf8("Code");
            ByteArrayOutputStream cb = new ByteArrayOutputStream();
            DataOutputStream cd = new DataOutputStream(cb);
            try {
                cd.writeShort(maxStack);
                cd.writeShort(maxLocals);
                cd.writeInt(bytecode.length);
                cd.write(bytecode);
                cd.writeShort(0); // exception_table_length
                cd.writeShort(0); // attributes_count
            } catch (IOException e) { throw new UncheckedIOException(e); }
            code.data = cb.toByteArray();
            m.attrs.add(code);
            methods.add(m);
        }

        MethodInfo getMethod(String name, String desc) {
            for (MethodInfo m : methods) {
                if (name.equals(utf(m.nameIdx)) && desc.equals(utf(m.descIdx))) return m;
            }
            throw new IllegalStateException("Method not found: " + name + desc);
        }

        void patchCode3(String methodName, String methodDesc, int pc, int expectedOp, String expectedTargetOrImm, String modScreenMethod, String modScreenDesc) {
            patchCall(methodName, methodDesc, pc, expectedOp, expectedTargetOrImm, "ModScreen", modScreenMethod, modScreenDesc);
        }

        void patchCall(String methodName, String methodDesc, int pc, int expectedOp, String expectedTargetOrImm, String owner, String target, String desc) {
            MethodInfo m = getMethod(methodName, methodDesc);
            Attr codeAttr = null;
            for (Attr a : m.attrs) {
                if ("Code".equals(utf(a.nameIdx))) { codeAttr = a; break; }
            }
            if (codeAttr == null) throw new IllegalStateException("No Code in " + methodName);
            byte[] d = codeAttr.data;
            int codeLen = ((d[4] & 0xff) << 24) | ((d[5] & 0xff) << 16) | ((d[6] & 0xff) << 8) | (d[7] & 0xff);
            int p = 8 + pc;
            if (pc < 0 || pc + 3 > codeLen) throw new IllegalStateException("Bad pc " + pc + " in " + methodName + " len=" + codeLen);
            int op = d[p] & 0xff;
            int operand = ((d[p + 1] & 0xff) << 8) | (d[p + 2] & 0xff);
            int modRef = ensureMethodref(owner, target, desc);
            if (op == 0xB8 && isMethodTarget(operand, owner, target, desc)) {
                return; // already patched idempotently
            }
            if (op != expectedOp) {
                throw new IllegalStateException("Unexpected opcode 0x" + Integer.toHexString(op) + " (expected 0x"
                        + Integer.toHexString(expectedOp) + ") at " + methodName + ":" + pc);
            }
            if (expectedOp == 0x11) {
                short signedImm = (short) operand;
                int want = Integer.parseInt(expectedTargetOrImm);
                if (signedImm != want) {
                    throw new IllegalStateException("Unexpected sipush " + signedImm + " (expected " + want + ") at " + methodName + ":" + pc);
                }
            } else {
                String actualTarget = describeCpRef(operand);
                if (!expectedTargetOrImm.equals(actualTarget)) {
                    throw new IllegalStateException("Unexpected CP ref " + actualTarget + " (expected "
                            + expectedTargetOrImm + ") at " + methodName + ":" + pc);
                }
            }
            d[p] = (byte) 0xB8; // invokestatic
            d[p + 1] = (byte) (modRef >>> 8);
            d[p + 2] = (byte) modRef;
        }

        void patchBipush(String methodName, String methodDesc, int pc, int expectedOld, int newVal) {
            MethodInfo m = getMethod(methodName, methodDesc);
            Attr codeAttr = null;
            for (Attr a : m.attrs) {
                if ("Code".equals(utf(a.nameIdx))) { codeAttr = a; break; }
            }
            if (codeAttr == null) throw new IllegalStateException("Missing Code in " + methodName);
            byte[] d = codeAttr.data;
            int op = d[8 + pc] & 0xff;
            if (op != 0x10) throw new IllegalStateException("Expected bipush at " + methodName + ":" + pc + " got " + op);
            int cur = d[8 + pc + 1];
            if (cur == newVal) return;
            if (cur != expectedOld) throw new IllegalStateException("Expected " + expectedOld + " at " + methodName + ":" + pc + " got " + cur);
            d[8 + pc + 1] = (byte) newVal;
        }

        boolean isMethodTarget(int cpIdx, String owner, String name, String desc) {
            if (cpIdx <= 0 || cpIdx >= cp.size()) return false;
            CpEntry e = cp.get(cpIdx);
            if (e == null || e.tag != 10) return false;
            CpEntry ce = cp.get(e.a);
            CpEntry ne = cp.get(e.b);
            return ce != null && ne != null && owner.equals(utf(ce.a)) && name.equals(utf(ne.a)) && desc.equals(utf(ne.b));
        }

        String describeCpRef(int cpIdx) {
            CpEntry e = cp.get(cpIdx);
            if (e == null || (e.tag != 9 && e.tag != 10 && e.tag != 11)) return "#" + cpIdx;
            CpEntry ce = cp.get(e.a);
            CpEntry ne = cp.get(e.b);
            return utf(ce.a) + "." + utf(ne.a) + ":" + utf(ne.b);
        }

        List<Integer> findOpWithTarget(String methodName, String methodDesc, int expectedOp, String target) {
            MethodInfo m = getMethod(methodName, methodDesc);
            Attr codeAttr = null;
            for (Attr a : m.attrs) if ("Code".equals(utf(a.nameIdx))) { codeAttr = a; break; }
            byte[] d = codeAttr.data;
            int codeLen = ((d[4] & 0xff) << 24) | ((d[5] & 0xff) << 16) | ((d[6] & 0xff) << 8) | (d[7] & 0xff);
            List<Integer> hits = new ArrayList<Integer>();
            for (int pc = 0; pc + 3 <= codeLen; pc++) {
                if ((d[8 + pc] & 0xff) == expectedOp) {
                    int ref = ((d[8 + pc + 1] & 0xff) << 8) | (d[8 + pc + 2] & 0xff);
                    if (ref > 0 && ref < cp.size() && target.equals(describeCpRef(ref))) {
                        hits.add(pc);
                    }
                }
            }
            return hits;
        }
    }

    private static void patchD(Path workDir, Path outDir) throws IOException {
        ClassFile cf = ClassFile.parse(workDir.resolve("d.class"));
        cf.patchCode3("<init>", "(Ltribes;)V", 11, 0xB6, "javax/microedition/lcdui/Canvas.setFullScreenMode:(Z)V",
                "setFullScreen", "(" + CANVAS + "Z)V");
        cf.patchCode3("a", "()V", 16, 0x11, "264", "bufW", "()I");
        cf.patchCode3("a", "()V", 19, 0x11, "352", "a0H", "()I");
        cf.patchCode3("a", "()V", 90, 0x11, "131", "splashX", "()I");
        cf.patchCode3("a", "()V", 93, 0x11, "168", "splashY", "()I");
        cf.patchCode3("b", "()V", 9, 0x11, "240", "w", "()I");
        cf.patchCode3("b", "()V", 12, 0x11, "321", "hPlus1", "()I");
        Files.write(outDir.resolve("d.class"), cf.toBytes());
        System.out.println("Patched d.class -> ModScreen");
    }

    private static void patchTextLayout(Path workDir, Path outDir) throws IOException {
        ClassFile cf = ClassFile.parse(workDir.resolve("TextLayout.class"));
        cf.patchCode3("clamp", "(II)I", 7, 0x11, "232", "clampLimitW", "()I");
        cf.patchCode3("clamp", "(II)I", 25, 0x11, "236", "clampRight", "()I");
        cf.patchCode3("clamp", "(II)I", 31, 0x11, "236", "clampRight", "()I");
        Files.write(outDir.resolve("TextLayout.class"), cf.toBytes());
        System.out.println("Patched TextLayout.class -> ModScreen");
    }

    private static void patchMenuViewport(Path workDir, Path outDir) throws IOException {
        ClassFile cf = ClassFile.parse(workDir.resolve("MenuViewport.class"));
        cf.patchCode3("paint", "(" + GFX + "IIIII)V", 39, 0x11, "208", "menuScrollX", "()I");
        cf.patchCode3("paint", "(" + GFX + "IIIII)V", 57, 0x11, "208", "menuScrollX", "()I");
        Files.write(outDir.resolve("MenuViewport.class"), cf.toBytes());
        System.out.println("Patched MenuViewport.class -> ModScreen");
    }

    private static void patchE(Path workDir, Path outDir) throws IOException {
        ClassFile cf = ClassFile.parse(workDir.resolve("e.class"));
        cf.patchCode3("b", "()V", 217, 0x11, "240", "w", "()I");
        cf.patchCode3("c", "()V", 10, 0x11, "288", "initViewH", "()I");
        cf.patchCode3("c", "()V", 22, 0xB5, "f.mb_O:I", "setMbO", "(Lf;I)V");
        for (int pc : new int[]{129, 135, 665, 712}) cf.patchCode3("c", "()V", pc, 0x11, "264", "bufW", "()I");
        for (int pc : new int[]{141, 147, 153, 159, 172, 191, 198, 205}) cf.patchCode3("c", "()V", pc, 0x11, "240", "w", "()I");
        cf.patchCode3("c", "()V", 222, 0x11, "352", "a0H", "()I");
        for (int pc : new int[]{228, 668, 715}) cf.patchCode3("c", "()V", pc, 0x11, "304", "bufH", "()I");
        for (int pc : new int[]{313, 319}) cf.patchCode3("c", "()V", pc, 0x11, "304", "hudY0", "()I");
        for (int pc : new int[]{325, 331, 343, 360}) cf.patchCode3("c", "()V", pc, 0x11, "326", "hudY1", "()I");
        cf.patchCode3("c", "()V", 404, 0x11, "298", "d4", "()I");
        cf.patchCode3("c", "()V", 410, 0x11, "272", "d5", "()I");
        cf.patchCode3("c", "()V", 422, 0x11, "234", "d7", "()I");
        cf.patchBipush("c", "()V", 279, 38, 44);
        cf.patchCode3("c", "()V", 439, 0x11, "282", "d10", "()I");
        cf.patchCode3("c", "()V", 446, 0x11, "320", "h", "()I");
        Files.write(outDir.resolve("e.class"), cf.toBytes());
        System.out.println("Patched e.class -> ModScreen");
    }

    private static void patchF(Path fPath, Path outPath) throws IOException {
        ClassFile cf = ClassFile.parse(fPath);

        addTouchBridge(cf, "modTouchDrawMenu", "c", "(III)V", new byte[]{0x1B, 0x1C, 0x1D});
        addTouchBridge(cf, "modTouchDrawRow", "b", "(III)V", new byte[]{0x1B, 0x1C, 0x1D});
        addTouchBridge(cf, "modTouchSelectBox", "aF", "()V", new byte[0]);
        addTouchBridge(cf, "modTouchRefreshQuickbar", "ai", "()V", new byte[0]);
        addTouchBridge(cf, "modDrawTerrain", "n", "()V", new byte[0]);
        int pendingPaint = cf.findFieldref("f", "z", "Z");
        cf.addMethod(0x0001, "modAcknowledgePaint", "()V", 2, 1, new byte[]{
            0x2A, 0x03, (byte) 0xB5, (byte) (pendingPaint >>> 8), (byte) pendingPaint, (byte) 0xB1
        });
        cf.patchCall("l", "()V", 6, 0xB6, "javax/microedition/lcdui/Canvas.repaint:()V",
                "ModFps", "repaint", "(Lf;)V");
        addTouchBridge(cf, "modDrawTerrainTiles", "o", "()V", new byte[0]);
        ByteArrayOutputStream tileRange = new ByteArrayOutputStream();
        String[] tileBounds = {"aj", "ak", "al", "am"};
        for (int i = 0; i < tileBounds.length; i++) {
            int field = cf.findFieldref("f", tileBounds[i], "I");
            tileRange.write(0x2A); // aload_0
            tileRange.write(0x15); // iload
            tileRange.write(i + 1);
            tileRange.write(0xB5); // putfield
            tileRange.write(field >>> 8);
            tileRange.write(field & 255);
        }
        int drawTiles = cf.findMethodref("f", "o", "()V");
        tileRange.write(new byte[]{0x2A, (byte) 0xB7, (byte) (drawTiles >>> 8), (byte) drawTiles, (byte) 0xB1});
        cf.addMethod(0x0001, "modDrawTerrainTiles", "(IIII)V", 2, 5, tileRange.toByteArray());
        int dirtyTiles = cf.findFieldref("f", "B", "Z");
        int dirtyRows = cf.findFieldref("f", "C", "Z");
        cf.addMethod(0x0001, "modTerrainDirty", "()Z", 2, 1, new byte[]{
            0x2A, (byte) 0xB4, (byte) (dirtyTiles >>> 8), (byte) dirtyTiles,
            0x2A, (byte) 0xB4, (byte) (dirtyRows >>> 8), (byte) dirtyRows,
            (byte) 0x80, (byte) 0xAC // ior, ireturn
        });
        int placement = cf.findFieldref("f", "s", "I");
        cf.addMethod(0x0001, "modTouchPlacement", "()I", 1, 1, new byte[]{
            0x2A, (byte) 0xB4, (byte) (placement >>> 8), (byte) placement, (byte) 0xAC
        });
        cf.patchCall("a", "(BII)V", 740, 0xB7, "f.c:(III)V", "ModTouchMenu", "draw", "(Lf;III)V");
        cf.patchCall("c", "(III)V", 23, 0xB8, "Mod.draw:(Lf;III)Z", "ModTouchMenu", "drawMod", "(Lf;III)Z");
        cf.patchCall("c", "(III)V", 209, 0xB7, "f.b:(III)V", "ModTouchMenu", "row", "(Lf;III)V");
        cf.patchCall("modBg", "(III)V", 15, 0xB7, "f.b:(III)V", "ModTouchMenu", "row", "(Lf;III)V");
        cf.patchCall("c", "(III)V", 272, 0xB6, "c.a:(IIIII)V", "ModTouchMenu", "text", "(Lc;IIIII)V");
        cf.patchCall("modText", "(III)V", 11, 0xB6, "c.a:(IIIII)V", "ModTouchMenu", "text", "(Lc;IIIII)V");
        cf.patchCall("modText", "(IILjava/lang/String;)V", 11, 0xB6, "c.a:(IIILjava/lang/String;I)V",
                "ModTouchMenu", "text", "(Lc;IIILjava/lang/String;I)V");
        cf.patchCall("h", "()V", 1, 0xB8, "ResponsiveKeys.begin:(Lf;)V", "ModTouch", "beginInputTick", "(Lf;)V");

        // Add lightweight bridge accessors on f.class so ModScreen can inspect buffers without field-name collisions.
        int gfxArrField = cf.findFieldref("f", "a", "[" + GFX);
        int bArrField = cf.findFieldref("f", "b", "[I");
        int cArrField = cf.findFieldref("f", "c", "[I");
        int cBoolMethod = cf.findMethodref("f", "c", "()Z");
        int aFrameMethod = cf.findMethodref("f", "a", "(" + GFX + "III)V");
        int aSpriteMethod = cf.findMethodref("f", "a", "(III)V");
        int dAnimMethod = cf.findMethodref("f", "d", "(IIII)V");
        int mRefreshMethod = cf.findMethodref("f", "m", "()V");
        int eArrField = cf.findFieldref("f", "e", "[B");
        int aByteArrField = cf.findFieldref("f", "a", "[B");
        int aShortArrField = cf.findFieldref("f", "a", "[S");
        int aBoolArrField = cf.findFieldref("f", "a", "[Z");
        int bBoolArrField = cf.findFieldref("f", "b", "[Z");
        int mbGetMethod = cf.findMethodref("ModBuildings", "get", "(Ljava/lang/Object;I)I");
        // Read the same resource indices the native HUD uses.
        cf.addMethod(0x0001, "modResourceIndex", "(I)I", 3, 2, new byte[]{
                0x2A, (byte) 0xB4, (byte) (aByteArrField >>> 8), (byte) aByteArrField,
                0x2A, (byte) 0xB4, (byte) (aShortArrField >>> 8), (byte) aShortArrField,
                0x11, 0x00, (byte) 146, 0x35, 0x1B, 0x60,
                (byte) 0xB8, (byte) (mbGetMethod >>> 8), (byte) mbGetMethod, (byte) 0xAC
        });

        cf.addMethod(0x0001, "modBufGfx", "(I)" + GFX, 2, 2, new byte[]{
                (byte) 0xB2, (byte) (gfxArrField >>> 8), (byte) gfxArrField, 0x1B, 0x32, (byte) 0xB0 // getstatic, iload_1, aaload, areturn
        });
        cf.addMethod(0x0001, "modSlotH", "(I)I", 2, 2, new byte[]{
                0x2A, (byte) 0xB4, (byte) (bArrField >>> 8), (byte) bArrField, 0x1B, 0x2E, (byte) 0xAC // aload_0, getfield, iload_1, iaload, ireturn
        });
        cf.addMethod(0x0001, "modSlotSrcY", "(I)I", 2, 2, new byte[]{
                0x2A, (byte) 0xB4, (byte) (cArrField >>> 8), (byte) cArrField, 0x1B, 0x2E, (byte) 0xAC
        });
        cf.addMethod(0x0001, "modCheckC", "()Z", 1, 1, new byte[]{
                0x2A, (byte) 0xB7, (byte) (cBoolMethod >>> 8), (byte) cBoolMethod, (byte) 0xAC // aload_0, invokespecial c()Z, ireturn
        });
        cf.addMethod(0x0001, "modDrawFrame", "(" + GFX + "III)V", 5, 5, new byte[]{
                0x2A, 0x2B, 0x1C, 0x1D, 0x15, 0x04, (byte) 0xB7, (byte) (aFrameMethod >>> 8), (byte) aFrameMethod, (byte) 0xB1
        });
        cf.addMethod(0x0001, "modDrawSprite", "(III)V", 4, 4, new byte[]{
                0x2A, 0x1B, 0x1C, 0x1D, (byte) 0xB6, (byte) (aSpriteMethod >>> 8), (byte) aSpriteMethod, (byte) 0xB1
        });
        cf.addMethod(0x0001, "modDrawAnim", "(IIII)V", 5, 5, new byte[]{
                0x2A, 0x1B, 0x1C, 0x1D, 0x15, 0x04, (byte) 0xB7, (byte) (dAnimMethod >>> 8), (byte) dAnimMethod, (byte) 0xB1
        });
        cf.addMethod(0x0001, "modRefreshMap", "()V", 1, 1, new byte[]{
                0x2A, (byte) 0xB7, (byte) (mRefreshMethod >>> 8), (byte) mRefreshMethod, (byte) 0xB1
        });
        cf.addMethod(0x0001, "modEByte", "(I)I", 2, 2, new byte[]{
                0x2A, (byte) 0xB4, (byte) (eArrField >>> 8), (byte) eArrField, 0x1B, (byte) 0xB8, (byte) (mbGetMethod >>> 8), (byte) mbGetMethod, (byte) 0xAC
        });
        cf.addMethod(0x0001, "modSlotActive", "(I)Z", 2, 2, new byte[]{
                0x2A, (byte) 0xB4, (byte) (aBoolArrField >>> 8), (byte) aBoolArrField, 0x1B, (byte) 0xB8, (byte) (mbGetMethod >>> 8), (byte) mbGetMethod, (byte) 0xAC
        });
        cf.addMethod(0x0001, "modSlotDirty", "(I)Z", 2, 2, new byte[]{
                0x2A, (byte) 0xB4, (byte) (bBoolArrField >>> 8), (byte) bBoolArrField, 0x1B, (byte) 0xB8, (byte) (mbGetMethod >>> 8), (byte) mbGetMethod, (byte) 0xAC
        });
        cf.addMethod(0x0001, "modPhysSlot", "(I)I", 3, 2, new byte[]{
                0x2A, (byte) 0xB4, (byte) (aByteArrField >>> 8), (byte) aByteArrField,
                0x2A, (byte) 0xB4, (byte) (aShortArrField >>> 8), (byte) aShortArrField,
                0x11, 0x00, (byte) 195, 0x35,
                0x1B, 0x60,
                (byte) 0xB8, (byte) (mbGetMethod >>> 8), (byte) mbGetMethod,
                (byte) 0xAC
        });
        cf.addMethod(0x0001, "modPhysSlot", "(I)I", 4, 2, new byte[]{
                0x2A, (byte) 0xB4, (byte) (aByteArrField >>> 8), (byte) aByteArrField,
                0x2A, (byte) 0xB4, (byte) (aShortArrField >>> 8), (byte) aShortArrField,
                0x11, 0x00, (byte) 195, 0x35,
                0x1B, 0x60,
                (byte) 0xB8, (byte) (mbGetMethod >>> 8), (byte) mbGetMethod,
                (byte) 0xAC
        });
        cf.addMethod(0x0001, "modPhysSlot", "(I)I", 3, 2, new byte[]{
                0x2A, (byte) 0xB4, (byte) (aByteArrField >>> 8), (byte) aByteArrField,
                0x2A, (byte) 0xB4, (byte) (aShortArrField >>> 8), (byte) aShortArrField,
                0x11, 0x00, (byte) 195, 0x35,
                0x1B, 0x60,
                (byte) 0xB8, (byte) (mbGetMethod >>> 8), (byte) mbGetMethod,
                (byte) 0xAC
        });

        // f.<init>(tribes) -> capture Canvas fullscreen dimensions immediately
        List<Integer> fsHits = cf.findOpWithTarget("<init>", "(Ltribes;)V", 0xB6,
                "javax/microedition/lcdui/Canvas.setFullScreenMode:(Z)V");
        for (int pc : fsHits) {
            cf.patchCode3("<init>", "(Ltribes;)V", pc, 0xB6,
                    "javax/microedition/lcdui/Canvas.setFullScreenMode:(Z)V",
                    "setFullScreen", "(" + CANVAS + "Z)V");
        }

        // origPaint(Graphics)
        cf.patchCode3("origPaint", "(" + GFX + ")V", 51, 0x11, "262", "bufWMinus2", "()I");
        cf.patchCode3("origPaint", "(" + GFX + ")V", 441, 0xB7, "f.a:(" + GFX + "III)V", "drawSlotPortrait", "(Lf;" + GFX + "III)V");
        cf.patchCode3("origPaint", "(" + GFX + ")V", 496, 0xB7, "f.a:(" + GFX + "III)V", "drawDivider", "(Lf;" + GFX + "III)V");
        cf.patchCode3("origPaint", "(" + GFX + ")V", 543, 0x11, "320", "h", "()I");
        cf.patchCode3("origPaint", "(" + GFX + ")V", 558, 0xB7, "f.a:(" + GFX + "III)V", "drawDivider", "(Lf;" + GFX + "III)V");
        cf.patchCode3("origPaint", "(" + GFX + ")V", 586, 0x11, "251", "wPlus11", "()I");
        cf.patchCode3("origPaint", "(" + GFX + ")V", 589, 0x11, "328", "hPlus8", "()I");
        cf.patchCode3("origPaint", "(" + GFX + ")V", 660, 0x11, "240", "w", "()I");
        cf.patchCode3("origPaint", "(" + GFX + ")V", 696, 0x11, "320", "h", "()I");
        cf.patchCode3("origPaint", "(" + GFX + ")V", 712, 0x11, "240", "w", "()I");

        // m(), n()
        cf.patchCode3("m", "()V", 25, 0xB7, "f.n:()V", "drawTerrain", "(Lf;)V");
        cf.patchCode3("m", "()V", 271, 0x11, "320", "h", "()I");
        cf.patchCode3("m", "()V", 291, 0xB6, "f.a:(III)V", "drawSpriteRepeatW", "(Lf;III)V");
        cf.patchCode3("n", "()V", 1, 0xB4, "f.ag:I", "prepareTerrainScroll", "(Lf;)I");
        cf.patchCode3("n", "()V", 160, 0x11, "264", "bufW", "()I");
        cf.patchCode3("n", "()V", 239, 0xB7, "f.o:()V", "drawExposedColumns", "(Lf;)V");
        cf.patchCode3("n", "()V", 301, 0xB7, "f.o:()V", "drawExposedRows", "(Lf;)V");
        cf.patchCode3("n", "()V", 454, 0x11, "264", "bufW", "()I");

        // a(BII) -> HUD fill + panel centering + right-anchored softkeys
        cf.patchCode3("a", "(BII)V", 6, 0xB7, "f.c:()Z", "onPanelBegin", "(Lf;)Z");
        cf.patchCode3("a", "(BII)V", 628, 0xB8, "ModBuildings.add:(II)I", "panelAddX", "(II)I");
        cf.patchCode3("a", "(BII)V", 641, 0xB8, "ModBuildings.add:(II)I", "panelAddY", "(II)I");

        // D() minimap centering
        cf.patchCode3("D", "()V", 55, 0xB8, "ModBuildings.add:(II)I", "addMenuOx", "(II)I");
        cf.patchCode3("D", "()V", 63, 0x11, "160", "minimap160", "()I");
        cf.patchCode3("D", "()V", 252, 0x11, "131", "minimap131", "()I");
        cf.patchCode3("D", "()V", 286, 0x11, "168", "minimap168", "()I");
        cf.patchCode3("D", "()V", 367, 0xB8, "ModBuildings.add:(II)I", "addMenuOx", "(II)I");
        cf.patchCode3("D", "()V", 378, 0x11, "160", "minimap160", "()I");

        // F()
        for (int pc : new int[]{199, 293, 394}) cf.patchCode3("F", "()V", pc, 0x11, "320", "h", "()I");
        cf.patchCode3("F", "()V", 373, 0xB6, "javax/microedition/lcdui/Graphics.drawImage:(" + IMG + "III)V",
                "drawFullCenterBg", "(" + GFX + IMG + "III)V");

        // G() Title Screen & Main Menu
        cf.patchCode3("G", "()V", 119, 0xB8, "f.a:(" + GFX + "IIII)V", "drawTitleGround", "(" + GFX + "IIII)V");
        cf.patchCode3("G", "()V", 124, 0xB5, "f.S:I", "setMenuS", "(Lf;I)V");
        cf.patchCode3("G", "()V", 131, 0xB5, "f.T:I", "setMenuT", "(Lf;I)V");
        cf.patchCode3("G", "()V", 329, 0xB6, "javax/microedition/lcdui/Graphics.drawImage:(" + IMG + "III)V",
                "drawTiledHill", "(" + GFX + IMG + "III)V");
        cf.patchCode3("G", "()V", 366, 0xB8, "f.a:(" + GFX + "IIII)V", "drawMenuSky", "(" + GFX + "IIII)V");
        cf.patchCode3("G", "()V", 384, 0x11, "240", "w", "()I");
        cf.patchCode3("G", "()V", 709, 0xB6, "f.a:(III)V", "drawSpriteCenteredMenu", "(Lf;III)V");
        cf.patchCode3("G", "()V", 714, 0xB5, "f.S:I", "setMenuS", "(Lf;I)V");
        cf.patchCode3("G", "()V", 721, 0xB5, "f.T:I", "setMenuT", "(Lf;I)V");
        cf.patchCode3("G", "()V", 756, 0x11, "320", "h", "()I");

        // H(), J(), K(), L(), M(), N(), O()
        cf.patchCode3("H", "()V", 156, 0x11, "320", "h", "()I");
        cf.patchCode3("J", "()V", 44, 0x11, "320", "h", "()I");
        cf.patchCode3("K", "()V", 51, 0x11, "320", "h", "()I");
        cf.patchCode3("L", "()V", 69, 0x11, "320", "h", "()I");
        cf.patchCode3("M", "()V", 53, 0x11, "264", "bufW", "()I");
        cf.patchCode3("M", "()V", 56, 0x11, "301", "mCopyH", "()I");
        cf.patchCode3("M", "()V", 122, 0x11, "320", "h", "()I");
        cf.patchCode3("N", "()V", 68, 0x11, "320", "h", "()I");
        cf.patchCode3("O", "()V", 46, 0x11, "264", "bufW", "()I");
        cf.patchCode3("O", "()V", 192, 0xB6, "f.a:(III)V", "drawSpriteRepeatW", "(Lf;III)V");
        cf.patchCode3("O", "()V", 231, 0x11, "320", "h", "()I");
        cf.patchCode3("O", "()V", 239, 0xB6, "f.a:(III)V", "drawSpriteRepeatW", "(Lf;III)V");

        // d(II) unclip full buffer width
        cf.patchCode3("d", "(II)V", 880, 0x11, "528", "bufW", "()I");

        //cutscene P() & R()
        for (int pc : new int[]{46, 77, 170, 189, 301}) cf.patchCode3("P", "()V", pc, 0x11, "240", "w", "()I");
        cf.patchCode3("P", "()V", 69, 0x11, "336", "hPlus16", "()I");
        cf.patchCode3("P", "()V", 98, 0x11, "160", "halfH", "()I");
        cf.patchCode3("P", "()V", 175, 0xB8, "f.a:(" + GFX + "IIII)V", "drawCutsceneTop", "(" + GFX + "IIII)V");
        cf.patchCode3("P", "()V", 194, 0xB8, "f.a:(" + GFX + "IIII)V", "drawCutsceneBottom", "(" + GFX + "IIII)V");
        cf.patchCode3("P", "()V", 307, 0xB8, "f.a:(" + GFX + "IIII)V", "drawCutsceneMiddleBg", "(" + GFX + "IIII)V");
        cf.patchCode3("P", "()V", 366, 0xB7, "f.d:(IIII)V", "drawCutsceneAnim", "(Lf;IIII)V");
        cf.patchCode3("P", "()V", 381, 0xB7, "f.d:(IIII)V", "drawCutsceneAnim", "(Lf;IIII)V");
        cf.patchCode3("P", "()V", 584, 0x11, "320", "h", "()I");

        cf.patchCode3("R", "()V", 181, 0x11, "264", "bufW", "()I");
        cf.patchCode3("R", "()V", 281, 0x11, "264", "bufW", "()I");
        for (int pc : new int[]{237, 256}) cf.patchCode3("R", "()V", pc, 0x11, "240", "w", "()I");
        cf.patchCode3("R", "()V", 336, 0x11, "528", "bufW", "()I");

        // Z() quickbar center & a(9 boolean) viewport resize
        cf.patchCode3("Z", "()V", 366, 0x11, "240", "w", "()I");
        cf.patchCode3("a", "(ZZZZZZZZZ)V", 707, 0x11, "319", "hMinus1", "()I");

        Files.write(outPath, cf.toBytes());
        System.out.println("Patched f.class -> ModScreen");
    }

    private static void addTouchBridge(ClassFile cf, String alias, String original, String desc, byte[] args) {
        int method = cf.findMethodref("f", original, desc);
        byte[] code = new byte[args.length + 5];
        code[0] = 0x2A;
        System.arraycopy(args, 0, code, 1, args.length);
        int invoke = args.length + 1;
        code[invoke] = (byte) 0xB7;
        code[invoke + 1] = (byte) (method >>> 8);
        code[invoke + 2] = (byte) method;
        code[invoke + 3] = (byte) 0xB1;
        cf.addMethod(0x0001, alias, desc, args.length + 1, args.length + 1, code);
    }

    private static void patchCustomMapMenu(Path workDir, Path outDir) throws IOException {
        ClassFile cf = ClassFile.parse(workDir.resolve("CustomMapMenu.class"));
        for (String field : new String[]{"screen", "first", "cursor"}) {
            int ref = cf.findFieldref("CustomMapMenu", field, "I");
            cf.addMethod(0x0009, "touch_" + field, "()I", 1, 0, new byte[]{
                (byte) 0xB2, (byte) (ref >>> 8), (byte) ref, (byte) 0xAC
            });
            if ("cursor".equals(field)) {
                cf.addMethod(0x0009, "touch_cursor", "(I)V", 1, 1, new byte[]{
                    0x1A, (byte) 0xB3, (byte) (ref >>> 8), (byte) ref, (byte) 0xB1
                });
            }
        }
        int count = cf.findMethodref("CustomMapMenu", "itemCount", "(Lf;)I");
        cf.addMethod(0x0009, "touch_count", "(Lf;)I", 1, 1, new byte[]{
            0x2A, (byte) 0xB8, (byte) (count >>> 8), (byte) count, (byte) 0xAC
        });
        Files.write(outDir.resolve("CustomMapMenu.class"), cf.toBytes());
    }

    public static void main(String[] args) throws Exception {
        if (args.length < 2) throw new IllegalArgumentException("Usage: java PatchScreen.java <workDir> <outDir>");
        Path workDir = Paths.get(args[0]);
        Path outDir = Paths.get(args[1]);
        Files.createDirectories(outDir);
        patchD(workDir, outDir);
        patchTextLayout(workDir, outDir);
        patchMenuViewport(workDir, outDir);
        patchCustomMapMenu(workDir, outDir);
        patchE(workDir, outDir);
        Path fOut = outDir.resolve("f.class");
        Path fIn = Files.exists(fOut) ? fOut : workDir.resolve("f.class");
        patchF(fIn, fOut);
    }
}
