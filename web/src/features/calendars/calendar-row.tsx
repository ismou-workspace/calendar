import type { Account, Tint } from '@ismou-workspace/contracts';
import { AvatarStack, Menu, type MenuItem, Row, Switch } from '@ismou-workspace/ui';
import { useMessages } from '../../translations';

export interface CalendarRowProps {
  name: string;
  line: string;
  /** The calendar's colour, as a dot. */
  tint: Tint;
  /** Who else reaches it. */
  faces?: readonly Account[] | undefined;
  shown: boolean;
  onShown: () => void;
  menu: MenuItem[];
}

export function CalendarRow({ name, line, tint, faces, shown, onShown, menu }: CalendarRowProps) {
  const t = useMessages();
  return (
    <Row
      dot={tint}
      label={name}
      // The name opens the calendar's menu: there is no button of three dots.
      title={
        <Menu
          align="start"
          items={menu}
          trigger={
            <button type="button" className="text-left">
              {name}
            </button>
          }
        />
      }
      detail={line}
      actions={
        <>
          {faces && faces.length > 0 && (
            <AvatarStack
              people={faces.map(({ name: person, avatar }) => ({
                name: person,
                ...(avatar.kind === 'file' ? { photo: avatar.url } : { seed: avatar.seed }),
              }))}
            />
          )}
          <Switch
            label={<span className="sr-only">{t.calendars.show(name)}</span>}
            checked={shown}
            onCheckedChange={onShown}
          />
        </>
      }
    />
  );
}
