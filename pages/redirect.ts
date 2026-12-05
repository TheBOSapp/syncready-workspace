// Hands the answer of the Microsoft sign-in back to the app. It must not start the app or MSAL itself.
import { broadcastResponseToMainFrame } from "@azure/msal-browser/redirect-bridge";

broadcastResponseToMainFrame().catch((error: unknown) => {
  console.error(error);
  const text = document.querySelector("p");
  if (text) text.textContent = "Nie udało się dokończyć logowania. Zamknij tę stronę i uruchom The BOS ponownie.";
});
