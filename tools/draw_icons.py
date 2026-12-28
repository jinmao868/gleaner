# 生成图标：python3 tools/draw_icons.py <输出文件夹>（需要 pip install cairocffi）；当前采用方案 B
"""拾句 Gleaner 图标：三个候选方案，矢量绘制，每个尺寸单独渲染保证清晰。"""
import math
import cairocffi as cairo

ORANGE_TOP = (0.93, 0.42, 0.16)   # 渐变上
ORANGE_BOT = (0.72, 0.22, 0.05)   # 渐变下
CREAM = (1.0, 0.97, 0.92)
HIGHLIGHT = (1.0, 0.80, 0.30)


def rounded_square(ctx, x, y, w, r):
    ctx.new_sub_path()
    ctx.arc(x + w - r, y + r, r, -math.pi / 2, 0)
    ctx.arc(x + w - r, y + w - r, r, 0, math.pi / 2)
    ctx.arc(x + r, y + w - r, r, math.pi / 2, math.pi)
    ctx.arc(x + r, y + r, r, math.pi, 1.5 * math.pi)
    ctx.close_path()


def tile(ctx, S, pad_ratio):
    """橙色圆角底板。pad_ratio：四周留白占比（128 尺寸按 Chrome 规范留白）。"""
    pad = S * pad_ratio
    w = S - 2 * pad
    rounded_square(ctx, pad, pad, w, w * 0.24)
    g = cairo.LinearGradient(0, pad, 0, pad + w)
    g.add_color_stop_rgb(0, *ORANGE_TOP)
    g.add_color_stop_rgb(1, *ORANGE_BOT)
    ctx.set_source(g)
    ctx.fill()
    return pad, w


def grain(ctx, cx, cy, rx, ry, angle):
    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate(angle)
    ctx.scale(rx, ry)
    ctx.arc(0, 0, 1, 0, 2 * math.pi)
    ctx.restore()
    ctx.fill()


# ---------- A：麦穗（拾穗 = gleaning） ----------
def design_wheat(ctx, S, pad_ratio):
    pad, w = tile(ctx, S, pad_ratio)
    u = w / 100.0
    small = S <= 20
    ctx.save()
    ctx.translate(pad + 52 * u, pad + 50 * u)
    ctx.rotate(math.radians(-20))
    ctx.set_source_rgb(*CREAM)
    ctx.set_line_cap(cairo.LINE_CAP_ROUND)
    ctx.set_line_width((7 if small else 4.5) * u)
    ctx.move_to(0, 40 * u)
    ctx.line_to(0, -24 * u)
    ctx.stroke()
    if small:
        rows, rx, ry, dx = [-12, 6], 7.5 * u, 12 * u, 9 * u
    else:
        rows, rx, ry, dx = [-16, -2, 12], 5.6 * u, 9.5 * u, 8.5 * u
    for y in rows:
        grain(ctx, -dx, y * u, rx, ry, math.radians(-30))
        grain(ctx, dx, y * u, rx, ry, math.radians(30))
    grain(ctx, 0, (-28 if not small else -24) * u, rx * 0.95, ry * 1.1, 0)
    ctx.restore()


# ---------- B：引号 + 高亮条 ----------
def quote_mark(ctx, cx, cy, r):
    # 实心圆 + 向左下的尾巴，像一个粗体的「”」
    ctx.arc(cx, cy, r, 0, 2 * math.pi)
    ctx.fill()
    ctx.move_to(cx + r * 0.98, cy + r * 0.05)
    ctx.curve_to(cx + r * 1.05, cy + r * 1.6, cx + r * 0.1, cy + r * 2.45, cx - r * 0.95, cy + r * 2.7)
    ctx.curve_to(cx - r * 0.2, cy + r * 1.9, cx + r * 0.05, cy + r * 1.2, cx - r * 0.25, cy + r * 0.95)
    ctx.close_path()
    ctx.fill()


def design_quote(ctx, S, pad_ratio):
    pad, w = tile(ctx, S, pad_ratio)
    u = w / 100.0
    small = S <= 20
    # 高亮条
    ctx.set_source_rgba(*HIGHLIGHT, 1.0)
    rounded_square_h = lambda x, y, ww, hh, r: (ctx.new_sub_path(), ctx.arc(x + ww - r, y + r, r, -math.pi/2, 0), ctx.arc(x + ww - r, y + hh - r, r, 0, math.pi/2), ctx.arc(x + r, y + hh - r, r, math.pi/2, math.pi), ctx.arc(x + r, y + r, r, math.pi, 1.5*math.pi), ctx.close_path())
    rounded_square_h(pad + 20 * u, pad + (64 if not small else 62) * u, 60 * u, (13 if not small else 16) * u, 4 * u)
    ctx.fill()
    # 两个引号
    ctx.set_source_rgb(*CREAM)
    r = (11 if not small else 12.5) * u
    quote_mark(ctx, pad + 36 * u, pad + 32 * u, r)
    quote_mark(ctx, pad + 64 * u, pad + 32 * u, r)


# ---------- C：文字行 + 被拾起的一行 ----------
def design_lines(ctx, S, pad_ratio):
    pad, w = tile(ctx, S, pad_ratio)
    u = w / 100.0
    small = S <= 20
    ctx.set_line_cap(cairo.LINE_CAP_ROUND)
    lw = (11 if small else 8) * u
    ctx.set_line_width(lw)
    if small:
        lines = [(24, 30, 76), (24, 70, 60)]
        hl = (24, 50, 76)
    else:
        lines = [(24, 28, 76), (24, 72, 58)]
        hl = (24, 50, 76)
    ctx.set_source_rgba(*CREAM, 0.55)
    for x1, y, x2 in lines:
        ctx.move_to(pad + x1 * u, pad + y * u)
        ctx.line_to(pad + x2 * u, pad + y * u)
        ctx.stroke()
    # 被高亮、被拾起的那一行
    ctx.set_source_rgb(*HIGHLIGHT)
    ctx.set_line_width(lw * 1.9)
    ctx.move_to(pad + hl[0] * u, pad + hl[1] * u)
    ctx.line_to(pad + hl[2] * u, pad + hl[1] * u)
    ctx.stroke()
    ctx.set_source_rgb(*CREAM)
    ctx.set_line_width(lw)
    ctx.move_to(pad + (hl[0] + 6) * u, pad + hl[1] * u)
    ctx.line_to(pad + (hl[2] - 6) * u, pad + hl[1] * u)
    ctx.stroke()


DESIGNS = {"A": design_wheat, "B": design_quote, "C": design_lines}


def render(design, S, path):
    surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, S, S)
    ctx = cairo.Context(surf)
    ctx.set_antialias(cairo.ANTIALIAS_BEST)
    # 128 按 Chrome 规范四周留 8px 透明边；小尺寸铺满
    pad_ratio = 8 / 128 if S >= 48 else (1 / 32 if S >= 32 else 0.0)
    DESIGNS[design](ctx, S, pad_ratio)
    surf.write_to_png(path)


if __name__ == "__main__":
    import sys, os
    out = sys.argv[1]
    os.makedirs(out, exist_ok=True)
    for d in DESIGNS:
        for S in (16, 32, 48, 128):
            render(d, S, os.path.join(out, f"{d}-{S}.png"))
    print("done")
