import java.io.*;
import java.nio.file.*;

/**
 * Renames a class inside its own .class file by rewriting the Utf8 constant that this_class points to.
 * Usage: java RenameClass.java <in.class> <out.class> <newInternalName>
 * Fails if the old name is used by any other constant (e.g. as a descriptor), which would need a deeper rewrite.
 */
public class RenameClass {
    public static void main(String[] args) throws Exception {
        byte[] in = Files.readAllBytes(Paths.get(args[0]));
        String newName = args[2];
        DataInputStream d = new DataInputStream(new ByteArrayInputStream(in));
        if (d.readInt() != 0xCAFEBABE) throw new IllegalStateException("not a class file");
        d.readUnsignedShort();
        d.readUnsignedShort();
        int cpCount = d.readUnsignedShort();
        int[] tag = new int[cpCount];
        int[] start = new int[cpCount];
        int[] end = new int[cpCount];
        int[] classNameIdx = new int[cpCount];
        String[] utf = new String[cpCount];
        int pos = 10;
        for (int i = 1; i < cpCount; i++) {
            start[i] = pos;
            int t = in[pos] & 0xff;
            tag[i] = t;
            switch (t) {
                case 1: {
                    int len = ((in[pos + 1] & 0xff) << 8) | (in[pos + 2] & 0xff);
                    utf[i] = new String(in, pos + 3, len, "UTF-8");
                    pos += 3 + len;
                    break;
                }
                case 7: classNameIdx[i] = ((in[pos + 1] & 0xff) << 8) | (in[pos + 2] & 0xff); pos += 3; break;
                case 8: case 16: case 19: case 20: pos += 3; break;
                case 15: pos += 4; break;
                case 3: case 4: case 9: case 10: case 11: case 12: case 17: case 18: pos += 5; break;
                case 5: case 6: pos += 9; i++; break;
                default: throw new IllegalStateException("unknown cp tag " + t + " at " + i);
            }
            end[i] = pos;
        }
        int afterCp = pos;
        int thisClass = ((in[afterCp + 2] & 0xff) << 8) | (in[afterCp + 3] & 0xff);
        int nameIdx = classNameIdx[thisClass];
        String oldName = utf[nameIdx];
        for (int i = 1; i < cpCount; i++) {
            if (i != nameIdx && utf[i] != null && utf[i].contains("L" + oldName + ";")) {
                throw new IllegalStateException("old name used in descriptor at cp#" + i + ": " + utf[i]);
            }
        }
        for (int i = 1; i < cpCount; i++) {
            if (tag[i] == 7 && i != thisClass && classNameIdx[i] == nameIdx) {
                throw new IllegalStateException("utf8 shared with another class ref at cp#" + i);
            }
        }
        byte[] nb = newName.getBytes("UTF-8");
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(in, 0, start[nameIdx]);
        out.write(1);
        out.write(nb.length >> 8);
        out.write(nb.length & 0xff);
        out.write(nb);
        out.write(in, end[nameIdx], in.length - end[nameIdx]);
        Files.write(Paths.get(args[1]), out.toByteArray());
        System.out.println("renamed " + oldName + " -> " + newName + " (cp#" + nameIdx + ")");
    }
}
