'use strict';
const pair = document.querySelector('#pair');
const remove = document.querySelector('#remove');
const result = document.querySelector('#result');
async function saveDevice(digest) {
  pair.disabled = remove.disabled = true;
  try {
    const res = await fetch('api.php?route=floor%2Freplay-device', {
      method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({digest}), redirect:'error'
    });
    if (res.status === 401 || res.status === 403) {
      result.textContent = 'Sign in to the online calculator as a manager first.';
      return;
    }
    if (!res.ok || (await res.json()).connected !== !!digest) throw new Error();
    result.textContent = digest ? 'Computer connected for archive downloads.' : 'Archive access revoked.';
    document.querySelector('#code').value = '';
  } catch {
    result.textContent = 'Could not confirm the change. Check the connection and try again.';
  } finally {
    pair.disabled = remove.disabled = false;
  }
}
pair.onclick = () => {
  const digest = document.querySelector('#code').value.trim();
  if (/^[a-f0-9]{64}$/.test(digest)) saveDevice(digest);
  else result.textContent = 'Enter the 64-character pairing code.';
};
remove.onclick = () => saveDevice('');
