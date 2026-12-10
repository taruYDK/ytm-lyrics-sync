export function editableLineText(line) {
  if (line && Array.isArray(line.words) && line.words.length) {
    return line.words.map((word) => String((word && word.text) || "")).join("");
  }
  return String((line && line.text) || "");
}
