// בלי תווים שקל לבלבל ביניהם (0/O, 1/l/I)
const ALPHABET = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** סיסמה ראשונית אקראית (כ-93 סיביות), בקבוצות של ארבעה תווים כדי שיהיה קל להקליד */
export function temporaryPassword(): string {
  let value = "";
  while (value.length < 16) {
    for (const byte of crypto.getRandomValues(new Uint8Array(32))) {
      // דחיית ערכים מעל הכפולה הגדולה ביותר, כדי לשמור על התפלגות אחידה
      if (byte < 256 - (256 % ALPHABET.length) && value.length < 16) {
        value += ALPHABET[byte % ALPHABET.length];
      }
    }
  }
  return value.match(/.{4}/g)!.join("-");
}
