import { useEffect, useRef } from "react";
import { useLocation } from "react-router";
import { requestSync } from "./learnerSync";

/** A unit's study screens: its overview, Cards, Map, Practice and Learn (not the Study list or Progress). */
const STUDY_SCREEN = /^\/study\/(?!progress(?:\/|$))[^/]+/;

/** Whether moving from `from` to `to` leaves a study screen (to another screen, or to another unit). */
export function leftStudyScreen(from: string, to: string): boolean {
  return from !== to && STUDY_SCREEN.test(from);
}

/**
 * A study session ends, as far as the person is concerned, when they leave the study screens. Ask for a round then (forced, so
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
