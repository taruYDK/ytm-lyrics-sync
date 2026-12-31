// ---------- ホーム・検索など：開いたとき、ジャケットが届いた順にふわっと出る ----------
// YouTube Music marks a picture's box (loaded) once the picture is in. The styles (extra-motion.css) keep it unseen
// until then and fade it in. Faded in from its load event instead, it was already on the screen for a moment:
// it came, went and came again.
// Only until the page is scrolled: from then on pictures load before they come into sight, so the fades were
// not seen and only made scrolling heavier (by a tenth).
const PICTURES_CLASS = 'ytmls-pictures-arrive';
const PICTURES_CHECK_MS = 500;
function startPictureArrive() {
  // Not at the start: the pictures that come with the page itself are on the screen before YouTube Music marks
  // them, and would go. So this begins once those have their marks.
  const waiting = [...document.querySelectorAll('yt-img-shadow:not([loaded]) > img[src^="https"]')];
  if (!document.querySelector('yt-img-shadow[loaded]') || waiting.some(image => image.complete)) {
    setTimeout(startPictureArrive, PICTURES_CHECK_MS);
    return;
  }
  const {classList} = document.documentElement;
  document.addEventListener('ytmls-page-changed', () => classList.add(PICTURES_CLASS));
  addEventListener('wheel', () => classList.remove(PICTURES_CLASS), {capture: true, passive: true});
}
