import { useEffect, useState } from 'react';
import Image from 'next/image';
import { nextPaint } from './coffee-overlay';
import { bindPullToRefresh } from './pull-to-refresh-gesture';

export default function PullToRefresh({ pageRef }) {
  const [progress, setProgress] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    let active = true;
    const unbind = bindPullToRefresh(pageRef.current, setProgress, async () => {
      setRefreshing(true);
      await nextPaint();
      if (active) window.location.reload();
    });
    return () => {
      active = false;
      unbind();
    };
  }, [pageRef]);

  useEffect(() => {
    const distance = refreshing ? 1 : progress;
    pageRef.current.style.setProperty('--pull-distance', `${distance * 72}px`);
  }, [pageRef, progress, refreshing]);

  return (
    <div className="pull-to-refresh" role="status">
      {(progress > 0 || refreshing) && (
        <div
          className="pull-to-refresh__badge"
          style={{ '--pull-offset': `${progress * 24}px`, '--pull-turn': `${progress * 180}deg` }}
          data-refreshing={refreshing}
        >
          <Image src="/favicon.png" alt="" width={28} height={28} unoptimized />
          {refreshing ? 'Refreshing...' : (
            <span aria-hidden="true">{progress === 1 ? 'Release to refresh' : 'Pull to refresh'}</span>
          )}
        </div>
      )}
    </div>
  );
}
