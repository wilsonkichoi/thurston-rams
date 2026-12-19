// The game page's doorway. It asks who is signed in and loads the game. Everyone can play: a signed-in
// team member plays with the team's own roster and gets on the leaderboard; everyone else plays with
// made-up names, because the roster is only sent to team members.
const gate = document.getElementById("gate"), text = document.getElementById("gate-text"), actions = document.getElementById("gate-actions");
const say = (msg, html = "") => { text.textContent = msg; actions.innerHTML = html; };
const home = '<a class="btn" href="/">Back to the team site</a>';
try {
  let me = { signedIn: false, member: false, loginReady: false };
  try { me = await (await fetch("/api/me", { credentials: "same-origin" })).json(); } catch {}
  const { start } = await import("/game/main.js");
  await start(document.getElementById("app"), me);
} catch {
  if (gate && gate.isConnected) say("The game couldn't be loaded. Check your connection and try again.", '<a class="btn solid" href="/play">Try again</a> ' + home);
}
