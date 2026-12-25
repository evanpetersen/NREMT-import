chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

// Passively capture the Bearer token from any outgoing request to NREMT.
// Stored in session storage so the popup can read it without page injection.
chrome.webRequest.onBeforeSendHeaders.addListener(
  (details) => {
    if (!details.requestHeaders) return;
    const auth = details.requestHeaders.find(
      h => h.name.toLowerCase() === 'authorization'
    );
    if (auth && auth.value && auth.value.startsWith('Bearer ')) {
      chrome.storage.session.set({ nremtToken: auth.value.slice(7) });
    }
  },
  { urls: ['https://education.nremt.org/*', 'https://my.nremt.org/*'] },
  ['requestHeaders', 'extraHeaders']
);

// Remember which records NREMT accepted. This lives here, not in the side
// panel, so closing the panel mid-submission doesn't lose track of them.
let writeQueue = Promise.resolve();
chrome.runtime.onMessage.addListener((msg) => {
  if (msg.action !== 'recordSuccess') return;
  writeQueue = writeQueue.then(async () => {
    const { submitted = {} } = await chrome.storage.session.get('submitted');
    submitted[msg.id] = true;
    await chrome.storage.session.set({ submitted });
  }).catch(() => {});
});
