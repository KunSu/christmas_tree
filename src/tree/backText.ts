/**
 * Text on the back of a photo: the message, then "\n -- " and the signature
 * when there is one. Matches how the family tree wrote signatures by hand.
 */
export function composeBackText(message: string, signature: string | null): string {
  return signature ? `${message}\n -- ${signature}` : message;
}
