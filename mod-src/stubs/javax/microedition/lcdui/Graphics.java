package javax.microedition.lcdui;

/** Compile-only stub for J2ME Graphics (never packaged into the jar). */
public class Graphics {
    public void setColor(int rgb) {}
    public int getColor() { return 0; }
    public void fillRect(int x, int y, int w, int h) {}
    public void drawRect(int x, int y, int w, int h) {}
    public void drawLine(int x1, int y1, int x2, int y2) {}
    public int getClipX() { return 0; }
    public int getClipY() { return 0; }
    public int getClipWidth() { return 240; }
    public int getClipHeight() { return 320; }
    public void setClip(int x, int y, int w, int h) {}
    public void translate(int x, int y) {}
    public void drawImage(Image img, int x, int y, int anchor) {}
    public void drawRegion(Image src, int xSrc, int ySrc, int w, int h, int transform, int xDst, int yDst, int anchor) {}
}
