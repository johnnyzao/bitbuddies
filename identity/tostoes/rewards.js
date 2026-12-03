// Three proposals from the Quinas reward gallery. See README for origin and timing.
function add(demo, element, frames, delay, duration, easing = 'linear', fill = 'both') {
    const animation = element.animate(frames, { duration, delay, fill, easing });
    animation.pause();
    demo.animations.push(animation);
    return animation;
}

function flightFrames(spread, peak, index, dx, dy) {
    return [
        { opacity: 0, transform: 'translate(-15px,0) scale(.1)' },
        {
            offset: 0.2,
            opacity: 1,
            transform: `translate(${spread}px,${peak}px) scale(.85) rotate(${index % 2 ? 18 : -18}deg)`,
        },
        {
            offset: 0.42,
            opacity: 1,
            transform: `translate(${spread * 1.2}px,${peak + 38}px) scale(.78) rotate(${index * 18}deg)`,
        },
        {
            offset: 0.82,
            opacity: 1,
            transform: `translate(${dx * 0.78}px,${dy}px) scale(.55) rotate(${index * 35}deg)`,
        },
        { opacity: 0, transform: `translate(${dx}px,${dy}px) scale(.1)` },
    ];
}

export function aimCoins(world, coins) {
    if (!coins.length) return;
    const wallet = world.querySelector('.wallet');
    const icon = wallet.querySelector('img');
    // Layout offsets ignore both the wallet squash and the responsive stage scale.
    const targetX = wallet.offsetLeft + wallet.clientLeft + icon.offsetLeft + icon.offsetWidth / 2;
    const targetY = wallet.offsetTop + wallet.clientTop + icon.offsetTop + icon.offsetHeight / 2;
    for (const { animation, coin, spread, peak, i } of coins) {
        const dx = targetX - coin.offsetLeft - coin.offsetWidth / 2;
        const dy = targetY - coin.offsetTop - coin.offsetHeight / 2;
        animation.effect.setKeyframes(flightFrames(spread, peak, i, dx, dy));
    }
}

export function createRewardTracks(world, variant, coinPath = 'tostao.png') {
    const demo = { animations: [], coins: [] };
    const q = (selector) => world.querySelector(selector);
    const heroFrames =
        variant === 1
            ? [
                  { offset: 0, transform: 'translateY(35px) scale(0)', opacity: 0 },
                  { offset: 0.08, transform: 'translateY(35px) scale(.7)', opacity: 1 },
                  { offset: 0.32, transform: 'translateY(39px) scale(1.25,.62) rotate(-9deg)' },
                  { offset: 0.4, transform: 'translateY(38px) scale(1.3,.55) rotate(7deg)' },
                  { offset: 0.55, transform: 'translateY(-53px) scale(.74,1.35) rotate(-12deg)' },
                  { offset: 0.74, transform: 'translateY(9px) scale(1.18,.8) rotate(5deg)' },
                  { offset: 0.87, transform: 'translateY(-8px) scale(.94,1.07)' },
                  { offset: 1, transform: 'translateY(0) scale(1)', opacity: 1 },
              ]
            : [
                  { offset: 0, transform: 'translateY(66px) scale(.15)', opacity: 0 },
                  { offset: 0.17, transform: 'translateY(66px) scale(.65)', opacity: 1 },
                  { offset: 0.4, transform: 'translateY(72px) scale(1.18,.6) rotate(-10deg)' },
                  { offset: 0.48, transform: 'translateY(69px) scale(1.25,.5) rotate(8deg)' },
                  { offset: 0.64, transform: 'translateY(-38px) scale(.78,1.28) rotate(-13deg)' },
                  { offset: 0.82, transform: 'translateY(5px) scale(1.11,.9) rotate(4deg)' },
                  { offset: 1, transform: 'translateY(0) scale(1)', opacity: 1 },
              ];
    if (variant === 3) {
        heroFrames[1].opacity = 0;
        heroFrames[2].opacity = 0;
        heroFrames[3].opacity = 0;
        heroFrames[4].opacity = 1;
    }
    add(demo, q('.hero'), heroFrames, 0, 1300, 'linear');
    add(
        demo,
        q('.notice'),
        [
            { opacity: 0, transform: 'translateY(18px) scale(.84,.7)' },
            { offset: 0.56, opacity: 0, transform: 'translateY(18px) scale(.84,.7)' },
            { offset: 0.77, opacity: 1, transform: 'translateY(-4px) scale(1.06,1.08)' },
            { offset: 0.9, opacity: 1, transform: 'translateY(2px) scale(.98,.96)' },
            { opacity: 1, transform: 'none' },
        ],
        0,
        1320,
    );
    add(
        demo,
        q('.floor-shadow'),
        [
            { opacity: 0, transform: 'scale(.5)' },
            { offset: 0.25, opacity: 0.8, transform: 'scale(1.15)' },
            { offset: 0.5, opacity: 0.2, transform: 'scale(.6)' },
            { opacity: 0.5, transform: 'scale(.85)' },
        ],
        0,
        1300,
    );
    add(
        demo,
        q('.number'),
        [
            { transform: 'scale(.5)', opacity: 0 },
            { offset: 0.45, transform: 'scale(1.2)', opacity: 1 },
            { offset: 0.75, transform: 'scale(.96)' },
            { transform: 'scale(1)', opacity: 1 },
        ],
        880,
        480,
        'ease-out',
    );
    if (variant === 3) {
        add(
            demo,
            q('.envelope'),
            [
                { opacity: 0, transform: 'scale(.6) translateY(15px)' },
                { offset: 0.18, opacity: 1, transform: 'scale(1) translateY(0)' },
                { offset: 0.42, transform: 'scale(1.12,.78) rotate(-8deg)' },
                { offset: 0.5, transform: 'scale(1.16,.72) rotate(7deg)' },
                { offset: 0.7, transform: 'scale(.94,1.08) translateY(-6px)' },
                { transform: 'none', opacity: 1 },
            ],
            0,
            1200,
        );
        add(
            demo,
            q('.flap'),
            [{ transform: 'rotateX(0)' }, { transform: 'rotateX(170deg)' }],
            570,
            350,
            'cubic-bezier(.16,1,.3,1)',
        );
        add(
            demo,
            q('.seal'),
            [
                { opacity: 1, transform: 'scale(1)' },
                { opacity: 0, transform: 'scale(1.5) translateY(10px)' },
            ],
            560,
            170,
        );
    }
    for (let i = 0; i < 13; i++) {
        const star = document.createElement('i');
        star.className = 'star';
        world.append(star);
        const angle = (i / 13) * Math.PI * 2,
            x = Math.cos(angle) * (105 + (i % 3) * 25),
            y = Math.sin(angle) * (70 + (i % 4) * 13) - 15;
        add(
            demo,
            star,
            [
                { opacity: 0, transform: 'translate(0,0) scale(0)' },
                {
                    offset: 0.17,
                    opacity: 1,
                    transform: `translate(${x * 0.6}px,${y * 0.6}px) scale(${0.5 + (i % 3) * 0.3}) rotate(30deg)`,
                },
                {
                    offset: 0.65,
                    opacity: 1,
                    transform: `translate(${x * 0.94}px,${y * 0.94}px) scale(${0.55 + (i % 3) * 0.25}) rotate(75deg)`,
                },
                { opacity: 0, transform: `translate(${x}px,${y}px) scale(0) rotate(135deg)` },
            ],
            800 + i * 21,
            1600 + (i % 4) * 140,
            'linear',
        );
    }
    for (let i = 0; i < 26; i++) {
        const dot = document.createElement('i');
        dot.className = 'dust';
        world.append(dot);
        const x = Math.sin(i * 11.3) * 145,
            y = -65 - (i % 7) * 14;
        add(
            demo,
            dot,
            [
                { opacity: 0, transform: `translate(${x * 0.3}px,35px)` },
                { offset: 0.25, opacity: 0.8 },
                { offset: 0.65, opacity: 0.7 },
                { opacity: 0, transform: `translate(${x}px,${y}px) scale(.2)` },
            ],
            950 + (i % 9) * 95,
            1600 + (i % 4) * 230,
            'ease-out',
        );
    }
    const count = variant === 2 ? 9 : variant === 3 ? 7 : 4;
    for (let i = 0; i < count; i++) {
        const coin = document.createElement('img');
        coin.src = coinPath;
        coin.alt = '';
        coin.className = 'coin flying-coin';
        world.append(coin);
        const spread = (i - (count - 1) / 2) * 26,
            peak = -90 - Math.sin(((i + 1) / count) * Math.PI) * 50;
        const animation = add(
            demo,
            coin,
            flightFrames(spread, peak, i, 0, 0),
            variant === 2 ? 1150 + i * 100 : 2000 + i * 85,
            1600,
            'cubic-bezier(.32,.04,.35,1)',
        );
        demo.coins.push({ animation, coin, spread, peak, i });
    }
    add(
        demo,
        q('.wallet'),
        [
            { transform: 'scale(1)' },
            { offset: 0.22, transform: 'scale(1.12,.9)' },
            { offset: 0.5, transform: 'scale(.96,1.05)' },
            { transform: 'none' },
        ],
        3050,
        470,
    );
    add(
        demo,
        q('.wallet-gain'),
        [
            { opacity: 0, transform: 'translateY(9px)' },
            { offset: 0.16, opacity: 1, transform: 'translateY(0)' },
            { offset: 0.75, opacity: 1, transform: 'translateY(-4px)' },
            { opacity: 0, transform: 'translateY(-12px)' },
        ],
        3020,
        1450,
    );
    add(
        demo,
        q('.notice'),
        [
            { opacity: 1, translate: '0 0' },
            { opacity: 0, translate: '0 -8px' },
        ],
        4620,
        450,
        'ease-in',
        'forwards',
    );
    add(
        demo,
        q('.hero'),
        [
            { opacity: 1, translate: '0 0' },
            { opacity: 0, translate: '0 -12px' },
        ],
        4570,
        450,
        'ease-in',
        'forwards',
    );
    if (variant === 3)
        add(demo, q('.envelope'), [{ opacity: 1 }, { opacity: 0 }], 4570, 450, 'linear', 'forwards');
    return demo;
}
