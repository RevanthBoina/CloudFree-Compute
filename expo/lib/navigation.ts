import { router } from "expo-router";

/** Return to the previous screen when there is history, otherwise land on Home chat. */
export function goBackOrHome(): void {
  if (router.canGoBack()) router.back();
  else router.replace("/");
}

/** Open the Kaggle connect screen and return to the caller once the token is verified. */
export function openKaggleConnect(): void {
  router.push({ pathname: "/kaggle", params: { then: "back" } });
}

/** Open the sign-in screen and return to the caller once signed in. */
export function openSignIn(): void {
  router.push({ pathname: "/account", params: { then: "back" } });
}
