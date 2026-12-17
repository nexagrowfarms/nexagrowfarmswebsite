'use client';

import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { useEffect, useState } from 'react';

interface Review {
  _id: string;
  userName: string;
  rating?: number;
  comment: string;
  verifiedPurchase?: boolean;
}

export default function Reviews({ productId }: { productId: string }) {
  const { data } = useSession();
  const [reviews, setReviews] = useState<Review[]>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const ratings = reviews?.flatMap(row => row.rating ? [row.rating] : []) || [];
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/reviews?productId=' + productId, { signal: controller.signal })
      .then(res => { if (!res.ok) throw Error(); return res.json(); }).then(setReviews)
      .catch(() => { if (!controller.signal.aborted) setError('Reviews unavailable. Please refresh to try again.'); });
    return () => controller.abort();
  }, [productId]);
  return <section>
    <h2>Customer reviews</h2>
    {error && <p role="alert">{error}</p>}
    {!reviews && !error && 'Loading reviews…'}
    {reviews?.length === 0 && <p>No reviews yet. Share your experience with this product.</p>}
    {ratings.length > 0 && <strong>★ {(ratings.reduce((a,b) => a+b,0)/ratings.length).toFixed(1)} / 5 · {ratings.length} rated</strong>}
    {reviews?.map(row => <article className="my-5" key={row._id}>
      <strong>{row.userName}</strong> {row.verifiedPurchase && '· Verified purchase'} {row.rating && '· ★ ' + row.rating}
      <p className="break-words">{row.comment}</p></article>)}
    {!data ? <Link className="ng-link mt-5" href={'/login?callbackUrl=/products/' + productId}>Sign in to write a review</Link> :
      <form className="grid gap-3 mt-5" onSubmit={async event => {
        event.preventDefault();
        const form = event.currentTarget;
        const fields = new FormData(form);
        setBusy(true);
        setError('');
        try {
          const res = await fetch('/api/reviews', { method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ productId, comment: fields.get('comment'), rating: Number(fields.get('rating')) || undefined }) });
          if (!res.ok) throw Error();
          const review = await res.json();
          setReviews(prev => [review, ...(prev || [])]);
          form.reset();
        } catch { setError('Could not submit your review. Please try again.'); }
        finally { setBusy(false); }
      }}>
        <select className="border rounded-lg p-3" aria-label="Rating" name="rating">
          <option value="">No star rating</option>
          {[5,4,3,2,1].map(i => <option key={i} value={i}>{i} / 5</option>)}
        </select>
        <textarea aria-label="Review" placeholder="Write a review" required maxLength={1500} name="comment" className="border rounded-lg p-3"/>
        <button disabled={busy || !reviews} className="ng-button">Submit review</button>
      </form>}
  </section>;
}
