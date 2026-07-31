(function () {
  var embedSelector = ".clab-ui-embed";
  var scheduled = false;
  var observer = null;

  function mountClabUiEmbeds() {
    scheduled = false;
    if (
      window.ClabUiEmbed &&
      typeof window.ClabUiEmbed.mountAll === "function"
    ) {
      window.ClabUiEmbed.mountAll();
    }
  }

  function scheduleMount() {
    if (scheduled) return;
    scheduled = true;
    window.requestAnimationFrame(mountClabUiEmbeds);
  }

  function isElement(node) {
    return node && node.nodeType === 1;
  }

  function isEmbedPlaceholder(node) {
    return isElement(node) && node.matches(embedSelector);
  }

  function containsEmbedPlaceholder(node) {
    return (
      isElement(node) &&
      typeof node.querySelector === "function" &&
      node.querySelector(embedSelector) !== null
    );
  }

  function isInsideEmbed(node) {
    return (
      isElement(node) &&
      typeof node.closest === "function" &&
      node.closest(embedSelector) !== null
    );
  }

  // Only remount when a new embed placeholder appears in the page shell.
  // Ignore mutations inside mounted viewers (React Flow updates fire constantly).
  function shouldSchedule(records) {
    for (var i = 0; i < records.length; i++) {
      var record = records[i];
      if (record.type !== "childList") continue;

      var added = record.addedNodes;
      for (var j = 0; j < added.length; j++) {
        var node = added[j];
        if (isInsideEmbed(node)) continue;
        if (isEmbedPlaceholder(node) || containsEmbedPlaceholder(node)) {
          return true;
        }
      }
    }
    return false;
  }

  function subscribeToZensical() {
    if (
      window.zensical &&
      window.zensical.document$ &&
      typeof window.zensical.document$.subscribe === "function"
    ) {
      window.zensical.document$.subscribe(scheduleMount);
      return true;
    }
    return false;
  }

  function startObserver() {
    if (observer || !document.body) return;
    observer = new MutationObserver(function (records) {
      if (shouldSchedule(records)) scheduleMount();
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
    });
  }

  function boot() {
    scheduleMount();
    startObserver();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }

  if (!subscribeToZensical()) {
    var subscriptionAttempts = 0;
    var subscriptionTimer = window.setInterval(function () {
      subscriptionAttempts += 1;
      if (subscribeToZensical() || subscriptionAttempts >= 20) {
        window.clearInterval(subscriptionTimer);
      }
    }, 100);
  }

  window.addEventListener("pageshow", scheduleMount);
  window.addEventListener("hashchange", scheduleMount);
})();
