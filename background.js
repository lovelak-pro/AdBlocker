// Background service worker for Ad Blocker
// Manages ad blocking rules and statistics

// Initialize on extension install
chrome.runtime.onInstalled.addListener(() => {
  // Initialize blocking statistics
  chrome.storage.local.get(["blockedCount"], (result) => {
    if (!result.blockedCount) {
      chrome.storage.local.set({ blockedCount: 0 });
    }
  });
  
  // Initialize ad blocking enabled state
  chrome.storage.local.get(["adBlockingEnabled"], (result) => {
    if (result.adBlockingEnabled === undefined) {
      chrome.storage.local.set({ adBlockingEnabled: true });
    }
  });
  
  console.log("Ad Blocker initialized");
});

// Note: Content scripts are automatically injected via manifest.json
// No need to manually inject them here

// Handle messages from content scripts
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "adBlocked") {
    // Increment blocked count
    const count = request.count || 1;
    chrome.storage.local.get(["blockedCount"], (result) => {
      const newCount = (result.blockedCount || 0) + count;
      chrome.storage.local.set({ blockedCount: newCount });
    });
    sendResponse({ success: true });
    return false; // Synchronous response
  } else if (request.action === "getStats") {
    chrome.storage.local.get(["blockedCount"], (result) => {
      sendResponse({ blockedCount: result.blockedCount || 0 });
    });
    return true; // Async response
  } else if (request.action === "toggleAdBlocking") {
    const enabled = request.enabled;
    chrome.storage.local.set({ adBlockingEnabled: enabled }, () => {
      // Update declarativeNetRequest rules
      if (enabled) {
        // Enable rules
        chrome.declarativeNetRequest.updateEnabledRulesets({
          enableRulesetIds: ["ruleset_1"]
        }).catch(() => {
          // Rules might already be enabled or not loaded yet
        });
      } else {
        // Disable rules
        chrome.declarativeNetRequest.updateEnabledRulesets({
          disableRulesetIds: ["ruleset_1"]
        }).catch(() => {
          // Rules might not be loaded yet
        });
      }
      sendResponse({ success: true });
    });
    return true; // Async response
  }
  return false;
});

// Update badge with blocked count (optional)
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "local" && changes.blockedCount) {
    const count = changes.blockedCount.newValue;
    // Only show badge if count is significant
    if (count > 0) {
      chrome.action.setBadgeText({ text: count > 99 ? "99+" : count.toString() });
      chrome.action.setBadgeBackgroundColor({ color: "#ef4444" });
    }
  }
});
