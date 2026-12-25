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
