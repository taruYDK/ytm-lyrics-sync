// The backup page's own question before something is replaced or deleted. The browser's confirm()
// is titled "an embedded page says" inside the settings on YouTube Music, and browsers may refuse it there.
// Resolves to true only for the confirming button (Escape and キャンセル: false).
function askConfirm({title, text, action, destructive = false}) {
  return new Promise(resolve => {
    const add = (parent, tag, props) => parent.appendChild(Object.assign(document.createElement(tag), props));
    const dialog = add(document.body, 'dialog', {className: 'ask'});
    add(dialog, 'h2', {id: 'askTitle', textContent: title});
    add(dialog, 'p', {id: 'askText', textContent: text});
    dialog.setAttribute('aria-labelledby', 'askTitle');
    dialog.setAttribute('aria-describedby', 'askText');
    const buttons = add(dialog, 'div', {className: 'ask-buttons'});
    const cancel = add(buttons, 'button', {type: 'button', className: 'button', textContent: 'キャンセル'});
    const ok = add(buttons, 'button', {
      type: 'button',
      className: `button ${destructive ? 'destructive' : 'default'}`,
      textContent: action
    });
    cancel.addEventListener('click', () => dialog.close());
    ok.addEventListener('click', () => dialog.close('ok'));
    dialog.addEventListener('close', () => {
      resolve(dialog.returnValue === 'ok');
      dialog.remove();
    });
    dialog.showModal();
    // Deleting is not one Enter away.
    (destructive ? cancel : ok).focus();
  });
}
