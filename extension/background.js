// Adds "Add to Wrong Answer Journal" to the right-click menu for highlighted text and
// opens the side panel. The highlighted question stays on this device until
// the student asks for a hint or a grade.
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: "bar10-coach", title: "Add to Wrong Answer Journal", contexts: ["selection"] });
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== "bar10-coach") return;
  // Open first: sidePanel.open must run inside the user gesture.
  chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
  await chrome.storage.session.set({ pendingQuestion: info.selectionText || "", pendingAt: Date.now() });
});
