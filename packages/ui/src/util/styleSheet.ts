/**
 * Put a stylesheet's text in the document, once per name.
 *
 * For a sheet that travels INSIDE a lazily-loaded chunk (`import css from
 * "./x.css?inline"`) rather than as a file of its own. The bundler's own way
 * of loading a lazy chunk's CSS is a second file and so a second request, and
 * on the server this project's first constraint is about, a request is the
 * expensive unit. Inline, the rules arrive in the one response that carries
 * the code which needs them.
 *
 * Order: the element is appended to the end of `<head>`, so its rules come
 * after every sheet that was there — which for a lazy chunk is every eager
 * sheet. That is the same place the bundler's `<link>` would have taken.
 *
 * Idempotent by name: a second call with the same name replaces the text of
 * the same element instead of adding one. A module evaluated twice (hot
 * reload in development) therefore leaves one copy of its rules, not two.
 */
export function installStyleSheet(name: string, css: string): void {
	const existing = [...document.head.querySelectorAll<HTMLStyleElement>("style[data-sheet]")]
		.find(el => el.dataset.sheet === name);
	const el = existing ?? document.createElement("style");
	el.dataset.sheet = name;
	el.textContent = css;
	if (existing === undefined) document.head.append(el);
}
