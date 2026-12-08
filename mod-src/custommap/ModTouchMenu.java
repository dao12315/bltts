/** Records the rows the original menu renderer actually draws. */
public final class ModTouchMenu {
    private static volatile Layout menu;
    private static int firstY;
    private static int secondY;
    private static int rowCount;
    private static boolean capturing;
    private static boolean modMenu;

    private static final class Layout {
        final f owner;
        final int state, page, customScreen, first, count, visible;
        final int left, right, top, step;
        final boolean musicMenu;

        Layout(f g, int first, int count, int left, int right, int top, int step,
               boolean musicMenu) {
            owner = g;
            state = g.mb_Q;
            page = Mod.page;
            customScreen = CustomMapMenu.touch_screen();
            this.first = first;
            this.count = count;
            visible = rowCount;
            this.left = left;
            this.right = right;
            this.top = top;
            this.step = step;
            this.musicMenu = musicMenu;
        }

        int selected() {
            return customScreen == 0 ? owner.modGet(2) : CustomMapMenu.touch_cursor();
        }

        void select(int index) {
            if (customScreen != 0) CustomMapMenu.touch_cursor(index);
            else owner.modSet(2, index);
            owner.modSet(3, 1);
        }
    }

    private ModTouchMenu() {}

    public static void draw(f g, int panel, int x, int y) {
        rowCount = 0;
        modMenu = false;
        capturing = true;
        try {
            g.modTouchDrawMenu(panel, x, y);
        } finally {
            capturing = false;
        }
        if (rowCount == 0) {
            menu = null;
            return;
        }
        boolean custom = g.mb_Q == 2 || CustomMapMenu.touch_screen() != 0;
        int first = custom ? CustomMapMenu.touch_first() : modMenu ? MenuViewport.first(g) : 0;
        int count = custom && CustomMapMenu.touch_screen() != 0
            ? CustomMapMenu.touch_count(g) : g.modGet(1);
        int step = rowCount > 1 ? secondY - firstY : g.modStep();
        int left = x + g.a;
        int right = 2 * g.modCenter(panel, x) - x + g.a;
        int top = firstY + g.b - step / 2;
        menu = step > 0 && count > 0
            ? new Layout(g, first, count, left, right, top, step, g.mb_Q == 12)
            : null;
    }

    public static boolean drawMod(f g, int panel, int x, int y) {
        modMenu = Mod.draw(g, panel, x, y);
        return modMenu;
    }

    public static void row(f g, int sprite, int x, int y) {
        if (capturing) {
            if (rowCount == 0) firstY = y;
            if (rowCount == 1) secondY = y;
            rowCount++;
        }
        g.modTouchDrawRow(sprite, x, y);
    }

    private static Layout current(f g) {
        Layout layout = menu;
        if (layout == null || layout.owner != g || layout.state != g.mb_Q
                || layout.page != Mod.page || layout.customScreen != CustomMapMenu.touch_screen()
                || isConfirmation(g)) return null;
        return layout;
    }

    static boolean isConfirmation(f g) {
        return g.mb_Q == 16 || g.promptActive() || (ConfirmPopulation.active && ConfirmPopulation.owner == g);
    }

    static boolean tap(f g, int x, int y) {
        Layout layout = current(g);
        if (layout == null || x < layout.left || x >= layout.right || y < layout.top) return false;
        int row = (y - layout.top) / layout.step;
        if (row >= layout.visible || layout.first + row >= layout.count) return false;
        int index = layout.first + row;
        if (!layout.musicMenu || MenuSelection.valid(index, layout.count)) {
            layout.select(index);
            ModTouch.tapKey(g, -5);
        }
        return true;
    }

    static boolean scroll(f g, int delta) {
        Layout layout = current(g);
        if (layout == null) return false;
        int index = Math.max(0, Math.min(layout.count - 1, layout.selected() + delta));
        if (layout.musicMenu) {
            int step = delta < 0 ? -1 : 1;
            while (index >= 0 && index < layout.count && !MenuSelection.valid(index, layout.count)) {
                index += step;
            }
        }
        if (index >= 0 && index < layout.count && index != layout.selected()) layout.select(index);
        return true;
    }
}
