/**
 * Whether this is a phone, as opposed to a narrow desktop window. Phones run the web app with no on-device model, so the
 * device state is decided by the device, not by window width.
 */
export const isPhoneDevice: boolean = (() => {
  if (typeof navigator === "undefined") return false;
  const nav = navigator as Navigator & { userAgentData?: { mobile?: boolean } };
  if (typeof nav.userAgentData?.mobile === "boolean") return nav.userAgentData.mobile;
  return /iPhone|iPod|Android.+Mobile/i.test(navigator.userAgent);
})();
