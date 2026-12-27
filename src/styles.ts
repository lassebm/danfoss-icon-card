import { css } from "lit";

export const cardStyles = css`
  :host {
    display: block;
    --di-heat: var(--state-climate-heat-color, #ff8100);
    --di-cool: var(--state-climate-cool-color, #2b9af9);
    --di-error: var(--error-color, #db4437);
    --di-warning: var(--warning-color, #ffa600);
    --di-muted: var(--secondary-text-color, #727272);
    --di-fill: color-mix(in srgb, var(--primary-text-color, #212121) 7%, transparent);
  }

  ha-card {
    container-type: inline-size;
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    overflow: hidden;
  }

  button {
    font: inherit;
    color: inherit;
    background: none;
    border: none;
    margin: 0;
    padding: 0;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  button:disabled {
    cursor: default;
    opacity: 0.5;
  }
  /* Already dimmed as a whole. */
  .stale button:disabled {
    opacity: 1;
  }
  button:focus-visible {
    outline: 2px solid var(--primary-color, #03a9f4);
    outline-offset: 2px;
  }

  .header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    padding: 4px 4px 0;
  }
  .title {
    font-size: var(--ha-font-size-xl, 20px);
    font-weight: 500;
    color: var(--ha-card-header-color, var(--primary-text-color));
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .all-rooms {
    display: flex;
    align-items: center;
    gap: 4px;
    margin-inline-start: auto;
  }
  .all-rooms-label {
    font-size: 12px;
    color: var(--di-muted);
    margin-inline-end: 4px;
  }

  .chip {
    flex: none;
    width: 32px;
    height: 32px;
    border-radius: 50%;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--di-muted);
    background: var(--di-fill);
    --mdc-icon-size: 18px;
    transition:
      background-color 0.2s,
      color 0.2s;
  }
  .chip:hover:not(:disabled) {
    color: var(--primary-text-color);
  }
  .chip.active {
    color: var(--primary-color, #03a9f4);
    background: color-mix(in srgb, var(--primary-color, #03a9f4) 20%, transparent);
  }
  .chip.off.active {
    color: var(--primary-text-color);
    background: color-mix(in srgb, var(--primary-text-color, #212121) 22%, transparent);
  }

  .alert {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    text-align: start;
    padding: 8px 12px;
    border-radius: 12px;
    font-size: 14px;
    color: var(--di-error);
    background: color-mix(in srgb, var(--di-error) 12%, transparent);
    --mdc-icon-size: 20px;
  }

  .strips {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 10px 4px 4px;
    border-top: 1px solid var(--divider-color, rgba(0, 0, 0, 0.12));
  }
  .strip {
    display: flex;
    gap: 4px;
  }
  .strip-label {
    font-size: 12px;
    color: var(--di-muted);
  }
  .strip + .strip-label {
    margin-top: 4px;
  }
  .output {
    flex: 1 1 0;
    min-width: 0;
    max-width: 44px;
    height: 26px;
    border-radius: 6px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 11px;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    color: var(--di-muted);
    background: color-mix(in srgb, var(--primary-text-color, #212121) 14%, transparent);
    transition:
      background-color 0.3s,
      color 0.3s,
      box-shadow 0.3s;
  }
  .output.heating {
    color: #fff;
    background: var(--di-heat);
    box-shadow: 0 0 8px color-mix(in srgb, var(--di-heat) 45%, transparent);
  }
  .output.cooling {
    color: #fff;
    background: var(--di-cool);
    box-shadow: 0 0 8px color-mix(in srgb, var(--di-cool) 45%, transparent);
  }
  .output.off,
  .output.unavailable {
    opacity: 0.55;
  }

  .rooms {
    display: flex;
    flex-direction: column;
  }
  .rooms.stale,
  .strips.stale {
    opacity: 0.5;
  }

  .room {
    padding: 8px 4px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .room + .room {
    border-top: 1px solid var(--divider-color, rgba(0, 0, 0, 0.12));
  }
  .room.compact {
    flex-direction: row;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 6px 12px;
  }
  /* Keep the name readable: on a narrow card the setpoint moves to a line of its own. */
  .room.compact .main {
    min-width: min(100%, 190px);
  }
  .room.unavailable {
    opacity: 0.5;
  }

  .main {
    display: flex;
    align-items: center;
    gap: 12px;
    flex: 1;
    min-width: 0;
    text-align: start;
    border-radius: 12px;
  }

  .shape {
    flex: none;
    width: 40px;
    height: 40px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--di-muted);
    background: var(--di-fill);
    --mdc-icon-size: 22px;
    transition:
      background-color 0.3s,
      color 0.3s,
      box-shadow 0.3s;
  }
  .room.heating .shape {
    color: var(--di-heat);
    background: color-mix(in srgb, var(--di-heat) 20%, transparent);
    box-shadow: 0 0 12px color-mix(in srgb, var(--di-heat) 35%, transparent);
  }
  .room.cooling .shape {
    color: var(--di-cool);
    background: color-mix(in srgb, var(--di-cool) 20%, transparent);
    box-shadow: 0 0 12px color-mix(in srgb, var(--di-cool) 35%, transparent);
  }

  .info {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .name {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 15px;
    font-weight: 500;
    color: var(--primary-text-color);
  }
  .name-text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .secondary {
    font-size: 12px;
    color: var(--di-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* A fault is shown in full, on more lines if need be: the row's dialog does not have the text.
     The temperature after it stays in one piece. */
  .secondary.has-fault {
    white-space: normal;
  }
  .reading {
    white-space: nowrap;
  }
  .fault {
    color: var(--di-error);
  }

  .badge {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 2px;
    font-size: 12px;
    font-weight: 400;
    --mdc-icon-size: 16px;
  }
  .badge.battery {
    color: var(--di-warning);
  }
  .badge.problem {
    color: var(--di-error);
  }

  .current {
    flex: none;
    font-size: 24px;
    font-weight: 400;
    font-variant-numeric: tabular-nums;
    color: var(--primary-text-color);
  }
  .room.is-off .current {
    color: var(--di-muted);
  }

  .controls {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px;
    padding-inline-start: 52px;
  }
  /* Too narrow for the buttons beside the icon column: give them the full width. */
  @container (max-width: 340px) {
    .controls {
      padding-inline-start: 0;
    }
  }
  .room.compact .controls {
    padding-inline-start: 0;
    flex: none;
  }
  .chips {
    display: flex;
    gap: 6px;
  }

  .stepper {
    margin-inline-start: auto;
    display: flex;
    align-items: center;
    height: 32px;
    border-radius: 16px;
    background: var(--di-fill);
    font-variant-numeric: tabular-nums;
  }
  .stepper button {
    flex: none;
    width: 32px;
    height: 32px;
    border-radius: 50%;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--di-muted);
    --mdc-icon-size: 18px;
  }
  .stepper button:hover:not(:disabled) {
    color: var(--primary-text-color);
  }
  .target {
    min-width: 46px;
    text-align: center;
    font-size: 14px;
    font-weight: 500;
    color: var(--primary-text-color);
    transition: color 0.2s;
  }
  .stepper.pending .target {
    color: var(--primary-color, #03a9f4);
  }
  .stepper.off {
    padding: 0 14px;
    font-size: 14px;
    color: var(--di-muted);
  }

  /* A room's last 24 hours. The bar is thin; the button around it is the larger target. */
  .history {
    display: flex;
    flex-direction: column;
    gap: 4px;
    width: 100%;
    padding: 6px 0 4px;
    margin: -4px 0;
    border-radius: 4px;
  }
  .room.compact .history {
    flex-basis: 100%;
  }
  .track {
    position: relative;
    height: 6px;
    border-radius: 3px;
    overflow: hidden;
    transition: box-shadow 0.2s;
  }
  .history:hover .track {
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--primary-text-color, #212121) 14%, transparent);
  }
  .segment {
    position: absolute;
    top: 0;
    bottom: 0;
    min-width: 1px;
    background: color-mix(in srgb, var(--primary-text-color, #212121) 12%, transparent);
  }
  .segment.heating {
    background: var(--di-heat);
  }
  .segment.cooling {
    background: var(--di-cool);
  }
  .graph {
    display: block;
    width: 100%;
    height: 40px;
    border-radius: 4px;
    overflow: hidden;
  }
  .graph .known {
    fill: var(--di-fill);
  }
  .graph .band.heating {
    fill: color-mix(in srgb, var(--di-heat) 40%, transparent);
  }
  .graph .band.cooling {
    fill: color-mix(in srgb, var(--di-cool) 40%, transparent);
  }
  .graph .line {
    fill: none;
    vector-effect: non-scaling-stroke;
    stroke-linejoin: round;
    stroke-linecap: round;
  }
  .graph .current {
    stroke: var(--primary-text-color, #212121);
    stroke-width: 1.5;
  }
  .graph .target {
    stroke: var(--di-muted);
    stroke-width: 1;
    stroke-dasharray: 3 3;
  }
  .caption {
    display: flex;
    justify-content: space-between;
    gap: 8px;
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    color: var(--di-muted);
  }
  /* The clock under a strip. */
  .hours {
    position: relative;
    height: 10px;
    margin-top: -1px;
  }
  .hour {
    position: absolute;
    top: 0;
    transform: translateX(-50%);
    font-size: 9px;
    line-height: 10px;
    color: var(--di-muted);
    white-space: nowrap;
  }
  .history.open .hours {
    margin-bottom: 2px;
  }

  .empty {
    padding: 16px 8px;
    color: var(--di-muted);
    text-align: center;
  }
`;
