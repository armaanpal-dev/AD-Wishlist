import '@shopify/ui-extensions/preact';
import { render } from 'preact';
export default async () => { render(<s-button onClick={() => shopify.action.presentModal()}>Customer wishlist</s-button>, document.body); };
