let artworkPromise;

async function loadArtwork() {
  const [idle,wave] = await Promise.all(['idle','wave'].map(async pose => {
    const response = await fetch(`./assets/kitten-${pose}.svg`);
    if (!response.ok) throw new Error(`Kitten ${pose} artwork: ${response.status}`);
    const document = new DOMParser().parseFromString(await response.text(),'image/svg+xml');
    if (document.querySelector('parsererror') || document.documentElement.localName !== 'svg') {
      throw new Error(`Invalid kitten ${pose} SVG`);
    }
    return document.documentElement;
  }));
  const head = idle.querySelector('#head');
  const restArm = idle.querySelector('#left-arm');
  const tail = idle.querySelector('#tail');
  const mouth = idle.querySelector('#mouth');
  const waveArm = wave.querySelector('#waving-arm');
  if (!head || !restArm || !tail || !mouth || !waveArm) throw new Error('Kitten artwork is missing an animation part');

  const whites = head.querySelectorAll('path[fill="#FFFDF5"]');
  const pupils = head.querySelectorAll('path[fill="#9D6B48"],path[fill="#533728"],path[fill="white"]');
  const lashes = head.querySelector('path[stroke="#BE8452"]');
  if (whites.length !== 2 || pupils.length !== 8 || !lashes) throw new Error('Kitten eye layers do not match the supplied artwork');
  const eyes = idle.ownerDocument.createElementNS(idle.namespaceURI,'g');
  const gaze = idle.ownerDocument.createElementNS(idle.namespaceURI,'g');
  eyes.setAttribute('class','cat-eye');
  gaze.setAttribute('class','cat-gaze');
  head.insertBefore(eyes,whites[0]);
  eyes.append(...whites,gaze,lashes);
  gaze.append(...pupils);

  restArm.setAttribute('class','cat-rest-arm');
  waveArm.setAttribute('class','cat-wave-arm');
  tail.setAttribute('class','cat-tail');
  mouth.setAttribute('class','cat-mouth');
  idle.querySelector('#cat').append(waveArm);
  // CSS owns all motion so the system's reduced-motion preference also stops the supplied SMIL animations.
  idle.querySelectorAll('animate,animateTransform,animateMotion').forEach(animation => animation.remove());
  idle.setAttribute('class','cat-art');
  idle.removeAttribute('width');
  idle.removeAttribute('height');
  idle.removeAttribute('aria-labelledby');
  idle.removeAttribute('aria-describedby');
  idle.setAttribute('aria-label','小橘，穿粉色衣服的橘色小猫');
  return idle;
}

function getArtwork() {
  if (!artworkPromise) artworkPromise = loadArtwork().catch(error => { artworkPromise = null; throw error; });
  return artworkPromise;
}

export function mountKittenHead(container) {
  getArtwork().then(artwork => {
    if (!container.isConnected) return;
    const avatar = document.createElementNS(artwork.namespaceURI,'svg');
    avatar.setAttribute('viewBox','22 -4 312 272');
    avatar.setAttribute('width','110');
    avatar.setAttribute('height','110');
    avatar.setAttribute('role','img');
    avatar.setAttribute('aria-label','小橘');
    const defs = artwork.querySelector('defs');
    if (!defs) throw new Error('Kitten artwork is missing its definitions');
    // Keep definitions inline: external SVG use loses gradient fills in Safari.
    avatar.append(document.importNode(defs,true),document.importNode(artwork.querySelector('#head'),true));
    avatar.querySelectorAll('[class]').forEach(node => node.removeAttribute('class'));
    container.replaceChildren(avatar);
  }).catch(error => {
    console.error('Kitten avatar could not be loaded',error);
    if (!container.isConnected) return;
    const retry = document.createElement('button');
    retry.type = 'button'; retry.className = 'secondary'; retry.textContent = '头像加载失败，点我重试';
    retry.onclick = () => mountKittenHead(container);
    container.replaceChildren(retry);
  });
}

export function mountKitten(button, onGreet) {
  button.disabled = true;
  getArtwork().then(artwork => {
    if (!button.isConnected) return;
    button.replaceChildren(document.importNode(artwork,true));
    button.disabled = false;
    button.onpointermove = event => {
      const bounds = button.getBoundingClientRect();
      button.style.setProperty('--look-x',`${Math.max(-3,Math.min(3,(event.clientX-bounds.left)/bounds.width*6-3))}px`);
      button.style.setProperty('--look-y',`${Math.max(-2,Math.min(2,(event.clientY-bounds.top)/bounds.height*4-2))}px`);
      button.classList.add('is-looking');
    };
    button.onpointerleave = button.onpointercancel = () => button.classList.remove('is-looking');
    button.onpointerup = event => { if (event.pointerType !== 'mouse') button.classList.remove('is-looking'); };
    button.onclick = () => {
      onGreet();
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      button.classList.add('is-waving');
      const motion = button.querySelector('.cat-wave-arm').getAnimations().find(animation => animation.animationName === 'kitten-wave');
      if (motion) motion.onfinish = motion.oncancel = () => button.classList.remove('is-waving');
    };
  }).catch(error => {
    console.error('Kitten artwork could not be loaded',error);
    if (!button.isConnected) return;
    button.disabled = false;
    button.textContent = '小橘还没加载好，点我重试';
    button.onclick = () => mountKitten(button,onGreet);
  });
}
