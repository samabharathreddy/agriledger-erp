// Browser-only password recovery. Never persist recovery links, passwords or tokens.
(() => {
  "use strict";
  const AUTH = "https://frljrnpeidnbhwruzowe.supabase.co";
  const KEY = "sb_publishable_PQL02OTXR_kK966Uiu2TEA__HtBvpKy";
  const byId = (id) => document.getElementById(id);
  const status = (message) => { byId("status").textContent = message; };
  let recoveryAccess = "";
  const hash = new URLSearchParams(location.hash.slice(1));
  if (hash.get("type") === "recovery" && hash.get("access_token")) {
    recoveryAccess = hash.get("access_token");
    byId("link-row").hidden = true;
    status("Recovery link opened. Choose your new password.");
  }
  // Remove any auth fragment immediately; it is never saved or passed elsewhere.
  if (location.hash) history.replaceState(null, "", location.pathname);
  const call = async (path, method, body, access) => {
    const response = await fetch(AUTH + "/auth/v1" + path, {
      method, credentials: "omit", cache: "no-store", redirect: "error",
      headers: { apikey: KEY, "Content-Type": "application/json",
        ...(access ? { Authorization: "Bearer " + access } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(15000)
    });
    const result = await response.json().catch(() => null);
    if (!response.ok) {
      const e = new Error(response.status === 429 ? "Too many requests. Wait a few minutes." :
        result?.error_code === "weak_password" ? "Choose a stronger password." :
        "The recovery request failed or expired. Request a fresh email and try again.");
      throw e;
    }
    return result;
  };
  byId("request").addEventListener("submit", async (event) => {
    event.preventDefault();
    byId("send").disabled = true;
    try {
      await call("/recover?redirect_to=" + encodeURIComponent(location.origin + location.pathname),
        "POST", { email: byId("email").value.trim() });
      status("Recovery request accepted. Check your registered email and spam folder.");
    } catch (e) { status(e.message || "Unable to request recovery."); }
    finally { byId("send").disabled = false; }
  });
  byId("reset").addEventListener("submit", async (event) => {
    event.preventDefault();
    const password = byId("password").value, confirm = byId("confirm").value;
    if (!byId("email").reportValidity()) { status("Enter your registered shop email first."); return; }
    if (password !== confirm || password.length < 12) { status("Passwords must match and have at least 12 characters."); return; }
    byId("change").disabled = true;
    try {
      if (!recoveryAccess) {
        // Only accept the original, unclicked link from this shop Auth project.
        // Do not follow redirects, open URLs or share the token with other sites.
        let link;
        try { link = new URL(byId("link").value.trim()); } catch { throw new Error("Paste the original recovery link from the email."); }
        const token = link.searchParams.get("token") || link.searchParams.get("token_hash");
        if (link.origin !== AUTH || link.pathname !== "/auth/v1/verify" ||
            link.searchParams.get("type") !== "recovery" || !token || !/^[A-Za-z0-9_-]{32,256}$/.test(token))
          throw new Error("This is not an AgriLedger recovery link.");
        const session = await call("/verify", "POST", { token_hash: token, type: "recovery" });
        if (!session || typeof session.access_token !== "string") throw new Error("Invalid or expired recovery link.");
        recoveryAccess = session.access_token;
        byId("link").value = "";
        byId("link-row").hidden = true;
      }
      const account = await call("/user", "GET", undefined, recoveryAccess);
      if (typeof account?.email !== "string" || account.email.toLowerCase() !== byId("email").value.trim().toLowerCase()) { recoveryAccess = ""; throw new Error("Recovery link does not belong to the entered shop email."); }
      await call("/user", "PUT", { password }, recoveryAccess);
      // End only this temporary recovery session; normal shop login is separate.
      await call("/logout?scope=local", "POST", {}, recoveryAccess).catch(() => {});
      recoveryAccess = "";
      byId("reset").reset();
      byId("reset").hidden = true;
      status("Password changed successfully. Return to AgriLedger and sign in with your new password.");
    } catch (e) { status(e.message || "Unable to reset password."); }
    finally { byId("password").value = ""; byId("confirm").value = ""; byId("change").disabled = false; }
  });
})();
