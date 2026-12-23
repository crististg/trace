/**
 * @jest-environment jsdom
 */
import {
  loginMethodCookie,
  readCookieChoice,
  rememberSidebar,
  saveCookieChoice,
  subscribeCookieChoice,
} from "./cookie-consent";

function cookieValue(name: string) {
  const match = document.cookie.split("; ").find((part) => part.startsWith(`${name}=`));
  return match ? match.slice(name.length + 1) : "";
}

function clearCookies() {
  document.cookie = "sidebar_state=; Path=/; Max-Age=0";
  document.cookie = `${loginMethodCookie}=; Path=/; Max-Age=0`;
}

describe("cookie consent", () => {
  beforeEach(() => {
    localStorage.clear();
    clearCookies();
    saveCookieChoice("accepted");
    localStorage.clear();
    clearCookies();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    localStorage.clear();
    clearCookies();
  });

  it("returns null when no choice has been stored", () => {
    expect(readCookieChoice()).toBeNull();
  });

  it("returns a stored accepted choice", () => {
    saveCookieChoice("accepted");
    expect(readCookieChoice()).toBe("accepted");
  });

  it("ignores an unknown stored value", () => {
    localStorage.setItem("trace-cookie-consent", "maybe");
    expect(readCookieChoice()).toBeNull();
  });

  it("returns null when reading storage throws", () => {
    jest.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(readCookieChoice()).toBeNull();
  });

  it("keeps the choice for the current page when storage is blocked", () => {
    jest.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    saveCookieChoice("accepted");
    expect(readCookieChoice()).toBe("accepted");
  });

  it("clears remembered cookies when the visitor rejects optional cookies", () => {
    document.cookie = "sidebar_state=true; Path=/";
    document.cookie = `${loginMethodCookie}=github; Path=/`;
    saveCookieChoice("rejected");
    expect(readCookieChoice()).toBe("rejected");
    expect(cookieValue("sidebar_state")).toBe("");
    expect(cookieValue(loginMethodCookie)).toBe("");
  });

  it("remembers the sidebar only after cookies are accepted", () => {
    rememberSidebar(true);
    expect(cookieValue("sidebar_state")).toBe("");

    saveCookieChoice("accepted");
    rememberSidebar(false);
    expect(cookieValue("sidebar_state")).toBe("false");
  });

  it("notifies subscribers when the stored choice changes in another tab", () => {
    const notify = jest.fn();
    const unsubscribe = subscribeCookieChoice(notify);

    window.dispatchEvent(new StorageEvent("storage", { key: "unrelated" }));
    expect(notify).not.toHaveBeenCalled();

    window.dispatchEvent(new StorageEvent("storage", { key: "trace-cookie-consent" }));
    window.dispatchEvent(new Event("trace-cookie-consent"));
    window.dispatchEvent(new Event("pageshow"));
    expect(notify).toHaveBeenCalledTimes(3);

    unsubscribe();
    window.dispatchEvent(new Event("pageshow"));
    expect(notify).toHaveBeenCalledTimes(3);
  });
});
