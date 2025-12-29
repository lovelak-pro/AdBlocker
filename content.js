// Content script for Ad Blocker
// Handles YouTube video time tracking and DOM-based ad removal

(function() {
  'use strict';

  // Check if ad blocking is enabled
  let adBlockingEnabled = true;
  let adBlockingInitialized = false;
  
  function checkAndInitAdBlocking() {
    chrome.storage.local.get(["adBlockingEnabled"], (result) => {
      // Explicitly check - default to true if undefined
      if (result.adBlockingEnabled === undefined) {
        adBlockingEnabled = true;
        chrome.storage.local.set({ adBlockingEnabled: true });
      } else {
        adBlockingEnabled = result.adBlockingEnabled === true;
      }
      
      if (adBlockingEnabled && !adBlockingInitialized) {
        // Wait a bit for DOM to be ready
        if (document.body) {
          initAdBlocking();
        } else {
          // Wait for body
          const checkBody = setInterval(() => {
            if (document.body) {
              initAdBlocking();
              clearInterval(checkBody);
            }
          }, 50);
        }
        adBlockingInitialized = true;
      } else if (!adBlockingEnabled && adBlockingInitialized) {
        // If disabled, we can't really "unblock" already blocked content
        // But we can stop future blocking
        adBlockingInitialized = false;
      }
    });
  }
  
  // Check on load - try multiple times to ensure we get the state
  checkAndInitAdBlocking();
  
  // Also check after a delay in case storage wasn't ready
  setTimeout(checkAndInitAdBlocking, 100);
  setTimeout(checkAndInitAdBlocking, 500);

  // Listen for ad blocking toggle
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === "local" && changes.adBlockingEnabled) {
      adBlockingEnabled = changes.adBlockingEnabled.newValue === true;
      if (adBlockingEnabled && !adBlockingInitialized) {
        initAdBlocking();
        adBlockingInitialized = true;
      } else if (!adBlockingEnabled) {
        adBlockingInitialized = false;
      }
    }
  });

  // Ad blocking patterns - MORE SPECIFIC to avoid false positives
  const adSelectors = [
    // REMOVED: '[class*="ad"]' and '[id*="ad"]' - too broad, causes false positives
    // Only use specific ad patterns
    '[data-ad]',
    '[data-advertisement]',
    '[data-ad-type]',
    // Specific ad containers
    '.google-ad',
    '.adsense',
    '.doubleclick',
    '.ad-banner',
    '.ad-wrapper',
    '.ad-container',
    '.ad-content',
    '.ad-box',
    '.ad-area',
    '.ad-section',
    '.ad-sidebar',
    '.ad-header',
    '.ad-footer',
    '.ad-popup',
    '.ad-overlay',
    // YouTube specific (from blockerList.json)
    '.ytp-ad-module',
    '.ytp-ad-overlay-container',
    '.ytp-ad-image-overlay',
    '#player-ads',
    '#masthead-ad',
    '.ytp-ad-text',
    '.ytp-ad-overlay-close-button',
    '.ytp-ad-skip-button',
    '.ytp-ad-overlay-slot',
    '.ytp-ad-image',
    '.ytp-ad-text-overlay',
    'div[id*="google_ads"]',
    'div[class*="google_ads"]',
    '[id*="player-ads"]',
    '[id*="masthead-ad"]',
    'iframe[src*="doubleclick"]',
    'iframe[src*="googlesyndication"]',
    'iframe[src*="advertisement"]',
    // General iframe ads
    'iframe[src*="/ads/"]',
    'iframe[src*="/advertising/"]',
    // Outbrain/Taboola
    '.OUTBRAIN',
    '.ob-widget',
    '.taboola',
    '.trc_rbox',
    // Facebook pixel
    'iframe[src*="facebook.com/tr"]',
    // Generic ad patterns
    '[class*="promo"][class*="ad"]',
    '[class*="banner"][class*="ad"]',
  ];

  // Track blocked elements to avoid double-counting
  const blockedElements = new WeakSet();
  let messageQueue = 0;
  let reportTimeout = null;

  // Report blocked ads with throttling
  function reportBlockedAds(count) {
    messageQueue += count;
    if (reportTimeout) clearTimeout(reportTimeout);
    
    reportTimeout = setTimeout(() => {
      if (messageQueue > 0) {
        chrome.runtime.sendMessage({ 
          action: "adBlocked", 
          count: messageQueue 
        }).catch(() => {});
        messageQueue = 0;
      }
    }, 500); // Report every 500ms
  }

  // Block ads function
  function blockAds() {
    if (!adBlockingEnabled || !adBlockingInitialized) return;
    
    if (!document.body) return; // Can't block if body doesn't exist yet

    let blockedCount = 0;
    
    // Remove ad elements
    adSelectors.forEach(selector => {
      try {
        const elements = document.querySelectorAll(selector);
        elements.forEach(element => {
          // Skip if already blocked
          if (blockedElements.has(element)) return;
          
          // Additional checks to avoid false positives
          if (shouldBlockElement(element) && element.isConnected) {
            // Mark as blocked
            blockedElements.add(element);
            
            // Hide first, then remove
            element.style.cssText = 'display: none !important; visibility: hidden !important; opacity: 0 !important; height: 0 !important; width: 0 !important; position: absolute !important; pointer-events: none !important;';
            try {
              element.remove();
            } catch (e) {
              // If remove fails, at least it's hidden
            }
            blockedCount++;
          }
        });
      } catch (e) {
        // Ignore invalid selectors
      }
    });

    // Block ads by URL patterns in iframes
    document.querySelectorAll('iframe').forEach(iframe => {
      try {
        if (blockedElements.has(iframe)) return;
        
        const src = iframe.src || iframe.getAttribute('data-src') || '';
        if (isAdUrl(src) && iframe.isConnected) {
          blockedElements.add(iframe);
          iframe.style.cssText = 'display: none !important; visibility: hidden !important;';
          try {
            iframe.remove();
          } catch (e) {
            // If remove fails, at least it's hidden
          }
          blockedCount++;
        }
      } catch (e) {
        // Cross-origin iframe access
      }
    });

    // Block script tags with ad URLs
    document.querySelectorAll('script[src]').forEach(script => {
      try {
        if (blockedElements.has(script)) return;
        
        const src = script.src || '';
        if (isAdUrl(src) && script.isConnected) {
          blockedElements.add(script);
          script.remove();
          blockedCount++;
        }
      } catch (e) {
        // Ignore errors
      }
    });

    // Block images with ad URLs
    document.querySelectorAll('img[src]').forEach(img => {
      try {
        if (blockedElements.has(img)) return;
        
        const src = img.src || img.getAttribute('data-src') || '';
        if (isAdUrl(src) && img.isConnected) {
          blockedElements.add(img);
          img.style.cssText = 'display: none !important; visibility: hidden !important;';
          try {
            img.remove();
          } catch (e) {
            // Ignore errors
          }
          blockedCount++;
        }
      } catch (e) {
        // Ignore errors
      }
    });

    // Report blocked ads
    if (blockedCount > 0) {
      reportBlockedAds(blockedCount);
    }
  }

  // Check if element should be blocked - MORE CONSERVATIVE
  function shouldBlockElement(element) {
    if (!element || !element.isConnected) return false;
    
    const text = (element.textContent || '').toLowerCase().substring(0, 300);
    const className = (element.className || '').toLowerCase();
    const id = (element.id || '').toLowerCase();
    const tagName = (element.tagName || '').toLowerCase();
    const combined = className + ' ' + id;
    
    // FALSE POSITIVE PATTERNS - DO NOT BLOCK THESE
    const falsePositivePatterns = [
      // Common words with 'ad'
      'add', 'added', 'adding', 'add-', 'address', 'admin', 'admin-',
      'adapter', 'adapt', 'advance', 'advancement', 'advanced',
      'advisory', 'advice', 'advocate', 'adjoin', 'adjacent',
      'adjust', 'adjustment', 'adventure', 'advent', 'adverse',
      // Navigation and UI elements
      'sidebar', 'header', 'footer', 'main', 'content', 'container',
      'section', 'article', 'nav', 'menu', 'button', 'link',
      // E-commerce
      'add-to-cart', 'add-to-bag', 'add-button', 'add-item',
      // Forms and inputs
      'address-field', 'address-input', 'address-form',
      'admin-panel', 'admin-menu', 'admin-page',
      'advanced-search', 'advanced-options', 'advanced-settings',
      // Social and user
      'badge', 'pad', 'padding', 'read', 'read-', 'readmore',
      'thread', 'threaded', 'trade', 'trademark',
      // Common CSS/UI classes that might contain 'ad'
      'badge', 'gradient', 'radial', 'shadow', 'padding', 'margin'
    ];
    
    // Check if it's a false positive - be very lenient here
    for (const pattern of falsePositivePatterns) {
      if (combined.includes(pattern)) {
        // Only skip if it doesn't have strong ad indicators
        if (!combined.includes('advertisement') && 
            !combined.includes('advert-') && 
            !combined.includes('ad-') &&
            !combined.includes('_ad') &&
            !combined.includes('ad_') &&
            !id.startsWith('ad-') &&
            !className.includes(' ad-') &&
            !element.hasAttribute('data-ad')) {
          return false; // Don't block false positives
        }
      }
    }
    
    // STRONG AD INDICATORS - Only block if we're very confident
    const strongAdPatterns = [
      'advertisement',      // Explicit ad words
      'advert-',            // Advert prefix
      '-advert',            // Advert suffix
      'advert_',            // Advert with underscore
      '_advert',            // Advert with underscore
      'adsense',            // Google AdSense
      'google-ads',         // Google Ads
      'google_ads',         // Google Ads
      'doubleclick',        // DoubleClick
      'sponsored-content',  // Sponsored content
      'sponsored_post',     // Sponsored post
      'promo-ad',           // Promo ad
      'ad-banner',          // Ad banner
      'ad-wrapper',         // Ad wrapper
      'ad-container',       // Ad container
      'ad-content',         // Ad content
      'ad-box',             // Ad box
      'ad-area',            // Ad area
      'ad-section',         // Ad section
      'ad-sidebar',         // Ad sidebar (but be careful with this)
      'ad-popup',           // Ad popup
      'ad-overlay',         // Ad overlay
      'ad-header',          // Ad header (but be careful)
      'ad-footer'           // Ad footer (but be careful)
    ];
    
    // Check for strong ad indicators
    let hasStrongAdPattern = false;
    for (const pattern of strongAdPatterns) {
      if (combined.includes(pattern)) {
        hasStrongAdPattern = true;
        break;
      }
    }
    
    // Must have strong ad pattern OR multiple indicators
    if (!hasStrongAdPattern) {
      // Need at least 2 indicators to block
      let indicatorCount = 0;
      
      // Check for ad data attributes
      if (element.hasAttribute('data-ad') || 
          element.hasAttribute('data-advertisement') ||
          element.hasAttribute('data-ad-type') ||
          element.hasAttribute('data-ad-client') ||
          element.hasAttribute('data-ad-slot')) {
        indicatorCount++;
      }
      
      // Check for specific ad class/id patterns (more strict)
      const strictAdPatterns = [
        /^ad$/,
        /^ads$/,
        /^ad-\d+$/,      // ad-1, ad-2, etc.
        /^ad_[a-z]+$/i,  // ad_banner, ad_box, etc.
        /-ad-\d+$/,      // something-ad-1
        /^ad-[a-z]+$/i   // ad-banner, ad-box, etc.
      ];
      
      if (className) {
        const classes = className.split(/\s+/);
        for (const cls of classes) {
          for (const pattern of strictAdPatterns) {
            if (pattern.test(cls.trim())) {
              indicatorCount++;
              break;
            }
          }
        }
      }
      
      if (id) {
        for (const pattern of strictAdPatterns) {
          if (pattern.test(id.trim())) {
            indicatorCount++;
            break;
          }
        }
      }
      
      // Check text content for explicit ad text
      if (text.includes('advertisement') || 
          text.includes('sponsored by') ||
          text.includes('sponsored content') ||
          text.includes('promoted by') ||
          text.includes('this is an advertisement')) {
        indicatorCount++;
      }
      
      // Only block if we have multiple strong indicators
      if (indicatorCount < 2) {
        return false; // Not confident enough, don't block
      }
    }
    
    // Additional safety checks
    // Don't block main content areas
    if (tagName === 'main' || tagName === 'article' || tagName === 'section') {
      // Only block if it has very strong ad indicators
      if (!hasStrongAdPattern && !element.hasAttribute('data-ad')) {
        return false;
      }
    }
    
    // Don't block navigation
    if (tagName === 'nav' || combined.includes('navigation') || combined.includes('nav-')) {
      return false;
    }
    
    // Don't block if element is very large (likely main content)
    try {
      const rect = element.getBoundingClientRect();
      const width = rect.width;
      const height = rect.height;
      
      // If element is very large (likely main content area), don't block
      if (width > 800 && height > 600) {
        // Only block if it has very strong ad indicators
        if (!hasStrongAdPattern && !element.hasAttribute('data-ad')) {
          return false;
        }
      }
    } catch (e) {
      // Ignore errors
    }
    
    // If we got here, it's likely an ad
    return true;
  }

  // Check if URL is an ad
  function isAdUrl(url) {
    if (!url) return false;
    const adPatterns = [
      'doubleclick',
      'googlesyndication',
      'googleadservices',
      'adsafeprotected',
      'advertising.com',
      'outbrain',
      'taboola',
      'adsrvr',
      'adtechus',
      '/ads/',
      '/advertising/',
      '/advertisement/',
      'facebook.com/tr',
      'amazon-adsystem',
      'adnxs.com'
    ];
    
    return adPatterns.some(pattern => url.toLowerCase().includes(pattern));
  }

  // Initialize ad blocking
  function initAdBlocking() {
    // Block ads immediately if body exists
    if (document.body) {
      blockAds();
    }
    
    // Block ads on page load
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => {
        blockAds();
        // Block again after delays to catch lazy-loaded ads
        setTimeout(blockAds, 300);
        setTimeout(blockAds, 1000);
        setTimeout(blockAds, 3000);
        setTimeout(blockAds, 5000);
      });
    } else {
      // Page already loaded, block immediately and after delays
      setTimeout(blockAds, 50);
      setTimeout(blockAds, 300);
      setTimeout(blockAds, 1000);
      setTimeout(blockAds, 3000);
    }

    // Block ads periodically (for dynamically loaded content)
    const intervalId = setInterval(() => {
      if (adBlockingEnabled && document.body) {
        blockAds();
      } else if (!adBlockingEnabled) {
        clearInterval(intervalId);
      }
    }, 1500); // Check every 1.5 seconds

    // Use MutationObserver to block dynamically added ads
    const observer = new MutationObserver((mutations) => {
      if (adBlockingEnabled && document.body) {
        // Throttle observer callbacks but still respond quickly
        clearTimeout(observer.timeoutId);
        observer.timeoutId = setTimeout(() => {
          blockAds();
        }, 50); // Faster response to DOM changes
      }
    });

    // Start observing when body is available
    function startObserving() {
      if (document.body) {
        observer.observe(document.body, {
          childList: true,
          subtree: true,
          attributes: false,
          attributeOldValue: false
        });
        return true;
      }
      return false;
    }

    if (!startObserving()) {
      // Wait for body to be available
      const bodyObserver = new MutationObserver(() => {
        if (startObserving()) {
          bodyObserver.disconnect();
        }
      });
      
      if (document.documentElement) {
        bodyObserver.observe(document.documentElement, {
          childList: true,
          subtree: true
        });
      }
      
      // Fallback timeout
      setTimeout(() => {
        startObserving();
        bodyObserver.disconnect();
      }, 2000);
    }

    // Block YouTube video ads specifically
    if (window.location.hostname.includes('youtube.com')) {
      blockYouTubeAds();
    }
    
    console.log('[Ad Blocker] Initialized ad blocking');
  }

  // Block YouTube video ads (enhanced with blockerList.json selectors)
  function blockYouTubeAds() {
    // YouTube-specific ad selectors from blockerList.json
    const youtubeAdSelectors = [
      '.ytp-ad-image-overlay',
      '#player-ads',
      '#masthead-ad',
      '.ytp-ad-module',
      '.ytp-ad-overlay-container',
      '.ytp-ad-text',
      '.ytp-ad-overlay-close-button',
      '.ytp-ad-skip-button',
      '.ytp-ad-skip-button-modern',
      '.ytp-ad-overlay-slot',
      '.ytp-ad-image',
      '.ytp-ad-text-overlay',
      '[id*="player-ads"]',
      '[id*="masthead-ad"]'
    ];

    // Remove YouTube ad elements
    function removeYouTubeAds() {
      youtubeAdSelectors.forEach(selector => {
        try {
          const elements = document.querySelectorAll(selector);
          elements.forEach(element => {
            if (element && element.isConnected) {
              element.style.cssText = 'display: none !important; visibility: hidden !important; opacity: 0 !important; height: 0 !important; width: 0 !important;';
              try {
                element.remove();
              } catch (e) {
                // Ignore errors
              }
            }
          });
        } catch (e) {
          // Ignore invalid selectors
        }
      });
    }

    // Skip YouTube ads by seeking past them
    function skipYouTubeAd() {
      const video = document.querySelector('video');
      if (video) {
        const skipButton = document.querySelector('.ytp-ad-skip-button, .ytp-ad-skip-button-modern');
        if (skipButton && skipButton.offsetParent !== null) {
          skipButton.click();
          return true;
        }
        
        // If skip button not available, try to skip by seeking
        if (video.duration && video.currentTime < video.duration - 0.5) {
          const adOverlay = document.querySelector('.ytp-ad-overlay-container, .ytp-ad-module');
          if (adOverlay) {
            // Seek to end of video to skip ad
            if (video.readyState >= 2) {
              video.currentTime = video.duration;
            }
            removeYouTubeAds();
          }
        }
      }
      return false;
    }

    // Remove ads immediately
    removeYouTubeAds();
    skipYouTubeAd();

    // Watch for ad overlays and remove them
    const adObserver = new MutationObserver(() => {
      removeYouTubeAds();
      skipYouTubeAd();
    });

    if (document.body) {
      adObserver.observe(document.body, {
        childList: true,
        subtree: true
      });
    }

    // Also watch video element for ad state
    const video = document.querySelector('video');
    if (video) {
      // Intercept ad playback
      const originalPlay = video.play.bind(video);
      video.play = function() {
        const result = originalPlay();
        setTimeout(() => {
          skipYouTubeAd();
          removeYouTubeAds();
        }, 100);
        return result;
      };

      video.addEventListener('play', () => {
        setTimeout(() => {
          skipYouTubeAd();
          removeYouTubeAds();
        }, 300);
      });

      video.addEventListener('timeupdate', () => {
        // Check periodically if ad is playing
        if (video.currentTime < 5 && document.querySelector('.ytp-ad-module')) {
          skipYouTubeAd();
        }
      });
    }

    // Periodic cleanup
    setInterval(() => {
      if (adBlockingEnabled) {
        removeYouTubeAds();
        skipYouTubeAd();
      }
    }, 1000);
  }

  // YouTube video time tracking (existing functionality)
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === "getCurrentTime") {
      try {
        const video = document.querySelector("video");
        
        // If video exists and has a valid currentTime, respond immediately
        if (video && !isNaN(video.currentTime) && video.readyState >= 2) {
          sendResponse({ currentTime: Math.floor(video.currentTime) });
          return false; // Synchronous response sent
        }
        
        // Otherwise, wait a bit for video to load (async response)
        setTimeout(() => {
          try {
            const videoAfterWait = document.querySelector("video");
            if (videoAfterWait && !isNaN(videoAfterWait.currentTime)) {
              sendResponse({ currentTime: Math.floor(videoAfterWait.currentTime) });
            } else {
              sendResponse({ currentTime: 0 });
            }
          } catch (error) {
            console.error("Error in async video time retrieval:", error);
            sendResponse({ currentTime: 0 });
          }
        }, 100);
        
        // Return true to keep message channel open for async response
        return true;
      } catch (error) {
        console.error("Error getting video time:", error);
        sendResponse({ currentTime: 0 });
        return false;
      }
    }
    
    // Return false if we don't handle the message
    return false;
  });

})();