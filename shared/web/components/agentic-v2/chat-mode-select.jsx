"use client";

/**
 * Where a new Agentic Chat is kept: Synced, This device or Temporary.
 * ------------------------------------------------------------------
 * In the top bar (user, 2026-12-14), not the chat box: a quiet pill like
 * Quick Chat's Memory and Privacy pills, opening a HeroUI Select whose
 * options say what each choice means. The mode can only be picked before
 * the first message; after that (no `onChange`) the pill is read-only and
 * its hint is the tooltip.
 */

import { ChevronDown, Cloud, HardDrive, Timer } from "lucide-react";
import { ListBox, Select } from "@heroui/react";
import { useTranslation } from "react-i18next";
import { msg, tm } from "@/lib/i18n/msg";

export const MODE_META = {
  synced: { Icon: Cloud, label: msg("agents:composer.mode.synced.label", "Synced"), hint: msg("agents:composer.mode.synced.hint", "Saved to your account, on all your devices.") },
  device: { Icon: HardDrive, label: msg("agents:composer.mode.device.label", "This device"), hint: msg("agents:composer.mode.device.hint", "Saved only in this browser. Replies still use our servers.") },
  temporary: { Icon: Timer, label: msg("agents:composer.mode.temporary.label", "Temporary"), hint: msg("agents:composer.mode.temporary.hint", "Nothing is saved. Gone when you leave.") },
};

const PILL = "inline-flex h-7 items-center gap-1.5 rounded-lg px-1.5 text-sm text-muted outline-none transition-colors";

/**
 * @param {object} props
 * @param {"synced"|"device"|"temporary"} props.mode
 * @param {(mode:string) => void} [props.onChange] omitted once the chat has started
 */
export function ChatModeSelect({ mode, onChange }) {
  const { t } = useTranslation("agents");
  const meta = MODE_META[mode] || MODE_META.synced;
  const label = tm(t, meta.label);

  if (!onChange) {
    return (
      <span className={`${PILL} cursor-default`} title={tm(t, meta.hint)} data-testid="chat-mode-fixed">
        <meta.Icon className="size-4 shrink-0" aria-hidden />
        <span className="whitespace-nowrap max-sm:sr-only">{label}</span>
      </span>
    );
  }

  return (
    <Select
      aria-label={t("composer.chatMode.aria", "Chat mode")}
      selectedKey={mode}
      onSelectionChange={(key) => key && key !== mode && onChange(String(key))}
      className="w-auto min-w-0"
      data-testid="chat-mode-select"
    >
      <Select.Trigger
        className={`${PILL} min-h-0 w-auto border-0 bg-transparent shadow-none hover:bg-selected hover:text-ink data-[pressed=true]:bg-selected data-[focus-visible=true]:ring-2 data-[focus-visible=true]:ring-accent`}
        data-testid="chat-mode-trigger"
      >
        <meta.Icon className="size-4 shrink-0" aria-hidden />
        <Select.Value className="whitespace-nowrap text-sm text-inherit max-sm:sr-only">{label}</Select.Value>
        <ChevronDown className="size-3 shrink-0 opacity-50 max-sm:hidden" aria-hidden />
      </Select.Trigger>
      <Select.Popover placement="bottom end" className="w-[18rem] max-w-[calc(100vw-1.5rem)] rounded-xl border border-line bg-surface p-1.5 shadow-2xl">
        <ListBox className="flex flex-col gap-0.5 outline-none">
          {Object.entries(MODE_META).map(([key, m]) => (
            <ListBox.Item
              key={key}
              id={key}
              textValue={tm(t, m.label)}
              className="group flex cursor-pointer items-start gap-2.5 rounded-lg px-2.5 py-2 text-ink outline-none transition-colors data-[focused=true]:bg-selected data-[hovered=true]:bg-selected data-[selected=true]:bg-selected"
              data-testid={`chat-mode-${key}`}
            >
              <m.Icon className="mt-0.5 size-4 shrink-0 text-muted group-data-[selected=true]:text-accent" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-medium">{tm(t, m.label)}</span>
                <span className="mt-0.5 block text-[11.5px] leading-snug text-faint">{tm(t, m.hint)}</span>
              </span>
              <ListBox.Item.Indicator className="static mt-0.5 size-4 shrink-0 translate-y-0 text-accent" />
            </ListBox.Item>
          ))}
        </ListBox>
      </Select.Popover>
    </Select>
  );
}
