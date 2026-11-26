import { useEffect, useRef } from "react";
import { useLocation } from "react-router";
import { requestSync } from "./learnerSync";

/** A unit's study screens: its overview, Cards, Map, Practice and Learn (not the Study list or Progress). Group 1 is the unit. */
const STUDY_SCREEN = /^\/study\/(?!progress(?:\/|$))([^/]+)/;

/** Whether moving from `from` to `to` leaves a unit's study screens (for anywhere outside that unit). Moving between its own screens does not. */
export function leftStudyScreen(from: string, to: string): boolean {
  const unit = STUDY_SCREEN.exec(from)?.[1];
  if (unit === undefined) return false;
  return STUDY_SCREEN.exec(to)?.[1] !== unit;
}

/**
 * A study session ends, as far as the person is concerned, when they leave the unit's study screens (moving between its own
 * Cards, Practice and Learn is not leaving, so it does not use up the leader's gap between forced rounds). Ask for a round then (forced, so
 * the session in progress is sealed and uploaded) and not only at page hide or the five-minute round, so another device sees it
 * on its next pull. The leader's gap between forced rounds (two minutes) still applies, so moving between screens does not
 * make a round each time. Without an account nothing is running and this does nothing.
 */
export function useSyncOnStudyExit(): void {
  const { pathname } = useLocation();
  const previous = useRef(pathname);
  useEffect(() => {
    if (leftStudyScreen(previous.current, pathname)) void requestSync({ force: true }).catch(() => undefined);
    previous.current = pathname;
  }, [pathname]);
}
