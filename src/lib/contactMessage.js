/* The landing footer form's one network call: straight to Web3Forms, which
   emails the owner. Deliberately not callApi — a landing visitor has no
   account or token, and no server of ours sits in this path (see
   ContactForm.jsx for the reasoning). Returns whether the provider
   accepted the submission; a network failure throws for the caller to
   catch and report the same way. */

/* Web3Forms publishes the key in the page by design — it is a form
   identifier, not a credential, and the owner restricts it to this domain
   in the Web3Forms dashboard. VITE_WEB3FORMS_ACCESS_KEY overrides it
   without editing the source; the baked value is the owner's. */
const WEB3FORMS_ACCESS_KEY =
  import.meta.env.VITE_WEB3FORMS_ACCESS_KEY || '704837a3-a3d1-4888-86b4-14f7a7bd4171'

export function sendContactMessage({ typeLabel, name, email, message }) {
  return fetch('https://api.web3forms.com/submit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      access_key: WEB3FORMS_ACCESS_KEY,
      subject: `[Cadence] ${typeLabel}${name ? ` from ${name}` : ''}`,
      from_name: name || 'Cadence website',
      email,
      message: `Type: ${typeLabel}\n\n${message}`,
      botcheck: false,
    }),
  }).then(async (response) => {
    const data = await response.json().catch(() => null)
    return response.ok && data?.success === true
  })
}
