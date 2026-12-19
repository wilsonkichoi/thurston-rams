// The game page's doorway. This file is public and holds nothing about the team:
// it asks who is signed in, and only then loads the game (which the server sends to team members only).
const gate = document.getElementById("gate"), text = document.getElementById("gate-text"), actions = document.getElementById("gate-actions");
const say = (msg, html = "") => { text.textContent = msg; actions.innerHTML = html; };
const home = '<a class="btn" href="/">Back to the team site</a>';
try {
  const me = await (await fetch("/api/me", { credentials: "same-origin" })).json();
  if (me.member) {
    const { start } = await import("/game/main.js");
    await start(document.getElementById("app"), me);
  } else if (me.signedIn) say(`You're signed in as ${me.email}, but that email isn't on the team's invite list yet. Ask Coach to add it.`, home);
  else if (!me.loginReady) say("The game opens here once sign-in is switched on.", home);
  else say("The game is for Rams players and their families. Sign in with the email address you gave Coach, then come back.", '<a class="btn solid" href="/#play-signin">Sign in</a> ' + home);
} catch {
  if (gate && gate.isConnected) say("The game couldn't be loaded. Check your connection and try again.", '<a class="btn solid" href="/play">Try again</a> ' + home);
}
