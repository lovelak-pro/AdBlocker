// Theme management with persistence
const modeToggle = document.getElementById("mode");
const body = document.body;
const statusMessage = document.getElementById("status-message");
const modifyButton = document.getElementById("modify-url");
const videoTimeDisplay = document.getElementById("video-time");
const notYouTubeDisplay = document.getElementById("not-youtube");
const blockedCountDisplay = document.getElementById("blocked-count");
const adBlockingToggle = document.getElementById("ad-blocking-toggle");

// Load saved theme preference
function loadTheme() {
  chrome.storage.local.get(["theme"], (result) => {
    const savedTheme = result.theme || "light";
    if (savedTheme === "dark") {
      body.classList.add("dark-mode");
      modeToggle.innerHTML = "Dark";
    } else {
      body.classList.remove("dark-mode");
      modeToggle.innerHTML = "Light";
    }
  });
}

// Save theme preference
function saveTheme(theme) {
  chrome.storage.local.set({ theme: theme });
}

// Toggle theme
modeToggle.addEventListener("click", function () {
  const isDark = body.classList.contains("dark-mode");
  if (isDark) {
    body.classList.remove("dark-mode");
    modeToggle.innerHTML = "Light";
    saveTheme("light");
  } else {
    body.classList.add("dark-mode");
    modeToggle.innerHTML = "Dark";
    saveTheme("dark");
  }
});

// Initialize theme on load
loadTheme();

// Check if URL is already modified
function isUrlModified(url) {
  // Modified URLs have "youtube.com." (with dot immediately after .com)
  // Check for pattern like youtube.com./ or youtube.com.? or youtube.com.#
  return /youtube\.com\./.test(url);
}

// Format time (seconds to MM:SS)
function formatTime(seconds) {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

// Show status message
function showStatus(message, type = "") {
  statusMessage.textContent = message;
  statusMessage.className = `status-message ${type}`;
  if (message) {
    setTimeout(() => {
      statusMessage.textContent = "";
      statusMessage.className = "status-message";
    }, 3000);
  }
}

// Remove existing time parameter from URL
function removeTimeParam(url) {
  // Remove t= parameter and its value (handles both ?t= and &t=)
  return url.replace(/([?&])t=\d+[s]?(&|$)/, (match, prefix, suffix) => {
    return prefix === "?" && suffix === "&" ? "?" : suffix || "";
  }).replace(/[?&]$/, "");
}

// Add time parameter to URL
function addTimeParam(url, time) {
  const separator = url.includes("?") ? "&" : "?";
  return `${url}${separator}t=${time}s`;
}

// Get current video time from content script
async function getVideoTime(tabId) {
  return new Promise((resolve) => {
    chrome.tabs.sendMessage(
      tabId,
      { action: "getCurrentTime" },
      (response) => {
        if (chrome.runtime.lastError) {
          console.warn("Could not get video time:", chrome.runtime.lastError.message);
          resolve(0);
        } else {
          resolve(response && response.currentTime ? response.currentTime : 0);
        }
      }
    );
  });
}

// Modify YouTube URL
async function modifyYouTubeUrl() {
  try {
    modifyButton.disabled = true;
    modifyButton.classList.add("loading");
    showStatus("Processing...", "");

    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    
    if (!tab || !tab.url) {
      showStatus("Error: Could not get tab information", "error");
      modifyButton.disabled = false;
      modifyButton.classList.remove("loading");
      return;
    }

    const currentUrl = tab.url;
    
    // Check if already modified
    if (isUrlModified(currentUrl)) {
      showStatus("URL already modified!", "success");
      modifyButton.disabled = false;
      modifyButton.classList.remove("loading");
      return;
    }

    // Check if it's a YouTube watch URL or Shorts
    if (currentUrl.includes("youtube.com/watch") || currentUrl.includes("youtube.com/shorts")) {
      // Get current video time
      const currentTime = await getVideoTime(tab.id);
      
      // Modify URL: youtube.com -> youtube.com.
      let modifiedUrl = currentUrl.replace(/youtube\.com/g, "youtube.com.");
      
      // Remove existing time parameter
      modifiedUrl = removeTimeParam(modifiedUrl);
      
      // Add new time parameter if we have a video time
      if (currentTime > 0) {
        modifiedUrl = addTimeParam(modifiedUrl, currentTime);
      }
      
      // Update the tab
      await chrome.tabs.update(tab.id, { url: modifiedUrl });
      showStatus("Ad removed! Redirecting...", "success");
    } else {
      // For other YouTube pages, just add the dot
      const modifiedUrl = currentUrl.replace(/youtube\.com/g, "youtube.com.");
      await chrome.tabs.update(tab.id, { url: modifiedUrl });
      showStatus("URL modified! Redirecting...", "success");
    }
    
    // Close popup after a short delay
    setTimeout(() => {
      window.close();
    }, 500);
  } catch (error) {
    console.error("Error modifying URL:", error);
    showStatus("Error: " + error.message, "error");
    modifyButton.disabled = false;
    modifyButton.classList.remove("loading");
  }
}

// Update UI based on current tab
async function updateUI() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    
    if (!tab || !tab.url) {
      modifyButton.disabled = true;
      notYouTubeDisplay.style.display = "block";
      return;
    }

    const url = tab.url;
    const isYouTube = url.includes("youtube.com");
    const isModified = isUrlModified(url);
    const isWatchPage = url.includes("youtube.com/watch") || url.includes("youtube.com/shorts");

    // Show YouTube-specific button only on YouTube
    if (!isYouTube) {
      modifyButton.style.display = "none";
      notYouTubeDisplay.style.display = "none";
      videoTimeDisplay.style.display = "none";
    } else {
      modifyButton.style.display = "block";
      modifyButton.disabled = isModified;
      notYouTubeDisplay.style.display = "none";
      
      if (isModified) {
        modifyButton.textContent = "Already Modified";
      } else {
        modifyButton.textContent = "Remove YouTube Ad";
      }

      // Get and display video time for watch pages
      if (isWatchPage) {
        const currentTime = await getVideoTime(tab.id);
        if (currentTime > 0) {
          videoTimeDisplay.textContent = `Video time: ${formatTime(currentTime)}`;
          videoTimeDisplay.style.display = "block";
        } else {
          videoTimeDisplay.style.display = "none";
        }
      } else {
        videoTimeDisplay.style.display = "none";
      }
    }
  } catch (error) {
    console.error("Error updating UI:", error);
    modifyButton.disabled = true;
  }
}

// Event listener for modify button
modifyButton.addEventListener("click", modifyYouTubeUrl);

// Keyboard shortcuts
document.addEventListener("keydown", (e) => {
  // Ctrl+Shift+A or Cmd+Shift+A to remove ad
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === "A") {
    e.preventDefault();
    if (!modifyButton.disabled) {
      modifyYouTubeUrl();
    }
  }
  // Enter key to remove ad when button is focused
  if (e.key === "Enter" && document.activeElement === modifyButton && !modifyButton.disabled) {
    modifyYouTubeUrl();
  }
});

// Load and display ad blocking stats
function loadStats() {
  chrome.runtime.sendMessage({ action: "getStats" }, (response) => {
    if (chrome.runtime.lastError) {
      // Fallback to direct storage access if message fails
      chrome.storage.local.get(["blockedCount"], (result) => {
        blockedCountDisplay.textContent = (result.blockedCount || 0).toLocaleString();
      });
      return;
    }
    if (response && response.blockedCount !== undefined) {
      blockedCountDisplay.textContent = response.blockedCount.toLocaleString();
    }
  });
}

// Listen for storage changes to update stats in real-time
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "local" && changes.blockedCount) {
    blockedCountDisplay.textContent = changes.blockedCount.newValue.toLocaleString();
  }
});

// Load ad blocking toggle state
function loadAdBlockingToggle() {
  chrome.storage.local.get(["adBlockingEnabled"], (result) => {
    // Explicitly check for true/false, default to true only if undefined
    if (result.adBlockingEnabled === undefined) {
      adBlockingToggle.checked = true;
      chrome.storage.local.set({ adBlockingEnabled: true });
    } else {
      adBlockingToggle.checked = result.adBlockingEnabled === true;
    }
  });
}

// Handle ad blocking toggle
adBlockingToggle.addEventListener("change", function() {
  const enabled = adBlockingToggle.checked;
  // Save directly to storage first
  chrome.storage.local.set({ adBlockingEnabled: enabled }, () => {
    // Then notify background
    chrome.runtime.sendMessage({ action: "toggleAdBlocking", enabled: enabled }, () => {
      showStatus(enabled ? "Ad blocking enabled" : "Ad blocking disabled", enabled ? "success" : "");
      
      // Reload current tab to apply changes
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (tabs[0]) {
          chrome.tabs.reload(tabs[0].id);
        }
      });
    });
  });
});

// Update stats periodically
setInterval(loadStats, 2000);

// Update UI when popup opens
updateUI();
loadStats();
loadAdBlockingToggle();

// Listen for tab updates
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === "complete") {
    updateUI();
    loadStats();
  }
});