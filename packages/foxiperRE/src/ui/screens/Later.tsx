import { Button } from '../components/bits.tsx';
import { useApp } from '../lib.tsx';

const TEXT = {
  deals: { title: 'Deals', lead: 'This room is still under dust sheets.', body: 'It will read a signed contract, find each deadline with its page, and build the timeline after you confirm every date.', now: 'For now, add contract dates as tasks and they’ll show up on Today.', go: 'today' as const, label: 'Go to Today' },
  sides: { title: 'Buyers & Sellers', lead: 'The boxes are still packed.', body: 'It will hold a path for each side: needs, showings and offers for buyers; appointment prep, launch and feedback for sellers. Pricing stays in your MLS.', now: 'For now, mark each person as a buyer, a seller or both, and keep their notes in People.', go: 'people' as const, label: 'Go to People' },
};
export function Later({ which }: { which: keyof typeof TEXT }) {
  const t = TEXT[which], { go } = useApp();
  return <div className="page"><h1 tabIndex={-1}>{t.title}</h1><p className="lead">{t.lead}</p><p>{t.body}</p><p>{t.now}</p><Button onClick={() => go(t.go)}>{t.label}</Button></div>;
}
