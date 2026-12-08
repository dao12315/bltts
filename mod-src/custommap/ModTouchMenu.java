/** Records the rows the original menu renderer actually draws. */
public final class ModTouchMenu {
    private static final java.util.ArrayList<String> labels = new java.util.ArrayList<String>();
    private static final int VIEW_STRIDE = 256;
    private static volatile Layout menu;
    private static volatile int viewRevision;
    private static String published = "";
    private static String[] nativeLabels;
    private static String[] nativeMessages;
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
        final String[] labels;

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
            labels = ModTouchMenu.labels.toArray(new String[rowCount]);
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
        labels.clear();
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
            labels.add(null);
        }
        g.modTouchDrawRow(sprite, x, y);
    }

    private static String gameLabel(int label) {
        if (f.mb_a != 0) return "";
        if (nativeLabels == null) nativeLabels = readText("/0/s");
        return label >= 0 && label < nativeLabels.length ? nativeLabels[label] : "";
    }

    private static String gameMessage(int label) {
        if (nativeMessages == null) nativeMessages = readText("/0/t");
        return label >= 0 && label < nativeMessages.length ? nativeMessages[label] : "";
    }

    private static String[] readText(String path) {
        java.util.ArrayList<String> decoded = new java.util.ArrayList<String>();
        // Read before the bitmap font converts the game's text into glyph indices.
        try (java.io.InputStream in = ModTouchMenu.class.getResourceAsStream(path)) {
            if (in != null) {
                StringBuilder line = new StringBuilder();
                int symbol;
                while ((symbol = in.read()) != -1) {
                    if (symbol == '|') {
                        decoded.add(line.toString().trim());
                        line.setLength(0);
                    } else {
                        int accent = symbol - 128;
                        if (accent >= 0 && accent < VietText.LETTERS.length()) {
                            line.append(VietText.LETTERS.charAt(accent));
                        } else if (symbol == 195) {
                            line.append('Đ');
                        } else if (symbol >= 32 && symbol < 127) {
                            line.append(symbol == 126 ? ' ' : (char) symbol);
                        }
                    }
                }
                if (line.length() != 0) decoded.add(line.toString().trim());
            }
        } catch (java.io.IOException ignored) {
            decoded.clear();
        }
        return decoded.toArray(new String[decoded.size()]);
    }

    public static void text(c renderer, int x, int y, int align, int label, int style) {
        if (capturing && rowCount > 0) labels.set(rowCount - 1, gameLabel(label));
        renderer.a(x, y, align, label, style);
    }

    public static void text(c renderer, int x, int y, int align, String label, int style) {
        if (capturing && rowCount > 0) labels.set(rowCount - 1, label);
        renderer.a(x, y, align, label, style);
    }

    private static String dialogKind(f g) {
        if (ConfirmPopulation.active && ConfirmPopulation.owner == g) return "population";
        if (g.promptActive()) return UnlockPrompt.confirming ? "unlock-confirm" : "unlock";
        if (g.mb_v != 1 && g.mb_Q == 16 && g.v == 59) return "sound";
        if (g.mb_v != 1 && g.mb_Q == 16 && g.v == 68) return "exit";
        if (g.mb_v != 1 && g.mb_Q == 16 && !gameMessage(g.v).isEmpty()) return "question";
        if (g.mb_v != 1 && g.mb_Q == 21 && !gameMessage(g.v).isEmpty()) return "native-notice";
        if (g.mb_v != 1 && CheatNotice.message != null && System.currentTimeMillis() < CheatNotice.until) return "notice";
        return "";
    }

    static void publish(f g) {
        String dialog = f.mb_a == 0 ? dialogKind(g) : "";
        Layout layout = g.mb_v == 1 || f.mb_a != 0 ? null : current(g);
        String state = "";
        if (!dialog.isEmpty()) {
            state = "\"dialog\":\"" + dialog + "\"";
            if ("notice".equals(dialog) || "native-notice".equals(dialog) || "question".equals(dialog)) {
                StringBuilder message = new StringBuilder(state).append(",\"message\":");
                appendLabel(message, "notice".equals(dialog) ? CheatNotice.message : gameMessage(g.v));
                state = message.toString();
            }
        } else if (layout != null && canShow(layout)) {
            StringBuilder out = new StringBuilder();
            out.append("\"state\":").append(layout.state)
                .append(",\"page\":").append(layout.page)
                .append(",\"custom\":").append(layout.customScreen)
                .append(",\"selected\":").append(layout.selected())
                .append(",\"first\":").append(layout.first)
                .append(",\"count\":").append(layout.count)
                .append(",\"rows\":[");
            for (int row = 0; row < layout.visible; row++) {
                if (row != 0) out.append(',');
                out.append("{\"label\":");
                appendLabel(out, layout.labels[row]);
                int index = layout.first + row;
                out.append(",\"enabled\":").append(!layout.musicMenu || MenuSelection.valid(index, layout.count)).append('}');
            }
            state = out.append(']').toString();
        }
        if (state.equals(published)) return;
        published = state;
        viewRevision = viewRevision % 0x7ffffe + 1;
        ModTouch.reportToWeb(state.isEmpty() ? "menu-view:null" : "menu-view:{\"revision\":" + viewRevision + ',' + state + '}');
    }

    private static boolean canShow(Layout layout) {
        if (layout.count >= VIEW_STRIDE || layout.first + layout.visible > layout.count) return false;
        for (String label : layout.labels) {
            if (label == null || label.trim().isEmpty()) return false;
        }
        return true;
    }

    private static void appendLabel(StringBuilder out, String label) {
        out.append('"');
        for (int i = 0; label != null && i < label.length(); i++) {
            char ch = label.charAt(i);
            if (ch == '"' || ch == '\\') out.append('\\');
            out.append(ch < 32 ? ' ' : ch);
        }
        out.append('"');
    }

    static void webInput(f g, int command, int data) {
        if (data / VIEW_STRIDE != viewRevision || published.isEmpty()) return;
        int value = data % VIEW_STRIDE;
        String dialog = dialogKind(g);
        if (command == -109) {
            if (value == 0 || (!dialog.isEmpty() && value == 1)) {
                ModTouch.tapKey(g, value == 1 ? -6 : -7);
            }
            return;
        }
        Layout layout = current(g);
        if (layout == null || !dialog.isEmpty() || g.mb_v == 1) return;
        if (command == -108) {
            scroll(g, value - 128);
        } else if (value >= layout.first && value < layout.first + layout.visible
                && (!layout.musicMenu || MenuSelection.valid(value, layout.count))) {
            layout.select(value);
            ModTouch.tapKey(g, -5);
        }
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
