import { getDraft } from '../shared/client.js';
import { renderReview } from './review.js';

const view = document.getElementById('view');
const id = decodeURIComponent(location.hash.slice(1));
const draft = await getDraft(id);
if (draft) {
  renderReview(view, draft, action => {
    view.textContent = action === 'confirm' ? 'Record saved.' : action === 'discard' ? 'Draft deleted.' : 'Draft closed.';
  });
} else view.textContent = 'This draft is no longer available.';
