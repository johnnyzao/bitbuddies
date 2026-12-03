/** 03 · Sinal, approved central reveal. Each layer owns its transform/opacity. */
export const NOTICE_ARRIVAL_MS = 820;

export const createNoticeArrival = root =>
{
    const animations = [];
    const track = (selector, frames, delay, duration, easing = 'cubic-bezier(.22,.61,.36,1)') =>
    {
        const element = root.querySelector(selector);
        const animation = element.animate(frames, { delay, duration, easing, fill: 'both' });
        animation.pause();
        animation.currentTime = 0;
        animations.push(animation);
    };

    track('.sinal-notice-beacon', [
        { opacity: 0, transform: 'translate(-50%, -50%) scaleY(.2)' },
        { opacity: 1, transform: 'translate(-50%, -50%) scaleY(1)', offset: .4 },
        { opacity: 0, transform: 'translate(-50%, -50%) scaleY(.8)' }
    ], 0, 300);
    track('.sinal-notice-panel', [
        { opacity: 0, transform: 'scaleX(.72) scaleY(.9)' },
        { opacity: 1, transform: 'scale(1.006)', offset: .75 },
        { opacity: 1, transform: 'none' }
    ], 65, 510);
    track('.sinal-notice-header', [ { opacity: 0, transform: 'translateY(-3px)' }, { opacity: 1, transform: 'none' } ], 190, 300);
    track('.sinal-notice-art', [
        { opacity: 0, transform: 'translateY(6px) scale(.87)' },
        { opacity: 1, transform: 'translateY(-2px) scale(1.04)', offset: .68 },
        { opacity: 1, transform: 'none' }
    ], 190, 480);
    track('.sinal-notice-title', [ { opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' } ], 240, 330);
    track('.sinal-notice-amount', [ { opacity: 0, transform: 'translateY(8px) scale(.97)' }, { opacity: 1, transform: 'none' } ], 285, 390);
    track('.sinal-notice-reading', [ { opacity: 0, transform: 'translateY(5px)' }, { opacity: 1, transform: 'none' } ], 310, 350);
    track('.sinal-notice-time', [ { opacity: 0 }, { opacity: 1 } ], 610, 160, 'linear');

    return animations;
};
