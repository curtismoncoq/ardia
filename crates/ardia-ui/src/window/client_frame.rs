use ardia_state::settings::WindowButtons;
use ardia_state::shortcuts::Platform;
use gpui::{
    AnyElement, CursorStyle, Decorations, IntoElement, MouseButton, ParentElement, ResizeEdge,
    Styled, Tiling, Window, WindowDecorations, div, prelude::*, px,
};

use super::layout::Rect;
use crate::window::caption_buttons::platform;

pub const EDGE: f32 = 5.0;
pub const CORNER: f32 = 10.0;

pub fn wanted_decorations(style: WindowButtons) -> WindowDecorations {
    match style {
        WindowButtons::Hidden => WindowDecorations::Server,
        WindowButtons::Native | WindowButtons::TrafficLights => WindowDecorations::Client,
    }
}

pub fn follow_decorations(style: WindowButtons, asked: &mut WindowDecorations, window: &Window) {
    let wanted = wanted_decorations(style);
    if wanted != *asked {
        *asked = wanted;
        window.request_decorations(wanted);
    }
}

fn open_edges(window: &Window) -> Option<Tiling> {
    if platform() != Platform::Linux
        || !window.is_resizable()
        || window.is_maximized()
        || window.is_fullscreen()
    {
        return None;
    }
    match window.window_decorations() {
        Decorations::Client { tiling } => Some(tiling),
        Decorations::Server => None,
    }
}

pub fn native_bounds(window: &Window, pane: Rect) -> Rect {
    let Some(tiled) = open_edges(window) else {
        return pane;
    };
    let (width, height) = crate::scale::logical_size(window.viewport_size());
    let radius = super::layout::WINDOW_CORNER_RADIUS;
    let clearance =
        crate::scale::points(px((radius * (1. - std::f32::consts::FRAC_1_SQRT_2)).ceil()));
    let left = !tiled.left && pane.x < clearance;
    let right = !tiled.right && pane.right() > width - clearance;
    let top = !tiled.top && pane.y < clearance;
    let bottom = !tiled.bottom && pane.bottom() > height - clearance;
    if (tiled.left && tiled.right)
        || (tiled.top && tiled.bottom)
        || !(left || right || top || bottom)
    {
        return pane;
    }
    let x = if left { clearance } else { pane.x };
    let y = if top { clearance } else { pane.y };
    let end = if right {
        width - clearance
    } else {
        pane.right()
    };
    let base = if bottom {
        height - clearance
    } else {
        pane.bottom()
    };
    Rect::new(x, y, (end - x).max(0.), (base - y).max(0.))
}

pub fn fit_native(pane: Rect, bounds: Rect, content: AnyElement) -> AnyElement {
    if bounds == pane {
        return content;
    }
    div()
        .relative()
        .size_full()
        .child(
            div()
                .absolute()
                .left(crate::scale::px(bounds.x - pane.x))
                .top(crate::scale::px(bounds.y - pane.y))
                .w(crate::scale::px(bounds.w))
                .h(crate::scale::px(bounds.h))
                .child(content),
        )
        .into_any_element()
}

pub fn decorate<T: ParentElement>(root: T, window: &mut Window) -> T {
    let Some(tiling) = open_edges(window) else {
        window.set_client_corner_radii(Default::default());
        return root;
    };
    let side = |edge: ResizeEdge| match edge {
        ResizeEdge::Top => tiling.top,
        ResizeEdge::Bottom => tiling.bottom,
        ResizeEdge::Left => tiling.left,
        ResizeEdge::Right => tiling.right,
        ResizeEdge::TopLeft => tiling.top || tiling.left,
        ResizeEdge::TopRight => tiling.top || tiling.right,
        ResizeEdge::BottomLeft => tiling.bottom || tiling.left,
        ResizeEdge::BottomRight => tiling.bottom || tiling.right,
    };
    let edges = [
        ResizeEdge::Top,
        ResizeEdge::Bottom,
        ResizeEdge::Left,
        ResizeEdge::Right,
        ResizeEdge::TopLeft,
        ResizeEdge::TopRight,
        ResizeEdge::BottomLeft,
        ResizeEdge::BottomRight,
    ]
    .into_iter()
    .filter(|edge| !side(*edge))
    .map(|edge| edge_grip(edge, tiling));
    let radius = |edge| {
        px(if side(edge) {
            0.
        } else {
            super::layout::WINDOW_CORNER_RADIUS
        })
    };
    window.set_client_corner_radii(gpui::Corners {
        top_left: radius(ResizeEdge::TopLeft),
        top_right: radius(ResizeEdge::TopRight),
        bottom_left: radius(ResizeEdge::BottomLeft),
        bottom_right: radius(ResizeEdge::BottomRight),
    });
    root.child(div().absolute().inset_0().children(edges))
}

fn edge_grip(edge: ResizeEdge, tiling: Tiling) -> AnyElement {
    let end = |tiled: bool| px(if tiled { 0.0 } else { CORNER });
    let (selector, cursor) = match edge {
        ResizeEdge::Top => ("resize-edge-top", CursorStyle::ResizeUpDown),
        ResizeEdge::Bottom => ("resize-edge-bottom", CursorStyle::ResizeUpDown),
        ResizeEdge::Left => ("resize-edge-left", CursorStyle::ResizeLeftRight),
        ResizeEdge::Right => ("resize-edge-right", CursorStyle::ResizeLeftRight),
        ResizeEdge::TopLeft => ("resize-edge-top-left", CursorStyle::ResizeUpLeftDownRight),
        ResizeEdge::BottomRight => (
            "resize-edge-bottom-right",
            CursorStyle::ResizeUpLeftDownRight,
        ),
        ResizeEdge::TopRight => ("resize-edge-top-right", CursorStyle::ResizeUpRightDownLeft),
        ResizeEdge::BottomLeft => (
            "resize-edge-bottom-left",
            CursorStyle::ResizeUpRightDownLeft,
        ),
    };
    let grip = div().absolute().debug_selector(move || selector.into());
    let grip = match edge {
        ResizeEdge::Top => grip
            .top_0()
            .left(end(tiling.left))
            .right(end(tiling.right))
            .h(px(EDGE)),
        ResizeEdge::Bottom => grip
            .bottom_0()
            .left(end(tiling.left))
            .right(end(tiling.right))
            .h(px(EDGE)),
        ResizeEdge::Left => grip
            .left_0()
            .top(end(tiling.top))
            .bottom(end(tiling.bottom))
            .w(px(EDGE)),
        ResizeEdge::Right => grip
            .right_0()
            .top(end(tiling.top))
            .bottom(end(tiling.bottom))
            .w(px(EDGE)),
        ResizeEdge::TopLeft => grip.top_0().left_0().size(px(CORNER)),
        ResizeEdge::TopRight => grip.top_0().right_0().size(px(CORNER)),
        ResizeEdge::BottomLeft => grip.bottom_0().left_0().size(px(CORNER)),
        ResizeEdge::BottomRight => grip.bottom_0().right_0().size(px(CORNER)),
    };
    grip.cursor(cursor)
        .on_mouse_down(MouseButton::Left, move |_, window, cx| {
            ardia_telemetry::counts::count("window_resizes_native");
            window.start_window_resize(edge);
            cx.stop_propagation();
        })
        .into_any_element()
}
