// "Type it twice" checks on the Create account form. Pure, so it is unit-tested with node --test.

/** Same phone number however it is written: "+91 98765 43210", "098765-43210" and "9876543210" differ only in punctuation/prefix. */
export const phonesMatch = (a: string, b: string) => {
  const key = (v: string) => v.replace(/\D/g, '').slice(-10)
  return key(a) !== '' && key(a) === key(b)
}

/** Same email address ignoring case and surrounding spaces. */
export const emailsMatch = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
