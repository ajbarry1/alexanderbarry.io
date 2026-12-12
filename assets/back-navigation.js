const backLink = document.querySelector('.page-back');

// Direct visits and arrivals from other sites use the link's regular destination.
if (backLink && document.referrer && window.history.length > 1) {
  const previousPage = new URL(document.referrer);
  if (previousPage.origin === window.location.origin &&
      previousPage.pathname !== window.location.pathname) {
    backLink.href = previousPage.href;
    backLink.setAttribute('aria-label', 'Back to previous page');
    backLink.addEventListener('click', (event) => {
      if (event.defaultPrevented || event.button !== 0 ||
          event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

      const navigation = window.navigation;
      if (navigation?.currentEntry) {
        const entries = navigation.entries().slice(0, navigation.currentEntry.index);
        const previousEntry = entries.findLast((entry) => (
          entry.url && new URL(entry.url).pathname !== window.location.pathname
        ));
        if (!previousEntry || new URL(previousEntry.url).pathname !== previousPage.pathname) return;

        event.preventDefault();
        navigation.traverseTo(previousEntry.key);
      } else if (!window.location.hash) {
        event.preventDefault();
        window.history.back();
      }
    });
  }
}
