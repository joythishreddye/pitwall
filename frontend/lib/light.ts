// The pages still on the dark shell, by their whole address. Any other address is a light page's (the homepage, the
// standings, the races, a race) or no page's ("/standings/2024"), and the page that says so is light too.
const DARK = /^\/(?:drivers(?:\/[^/]+)?|predictions|live|academy|chat|dashboard)\/?$/;

export const isLight = (pathname: string) => !DARK.test(pathname);
