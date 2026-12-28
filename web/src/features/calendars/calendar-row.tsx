import type { Account, Tint } from '@ismou-workspace/contracts';
import { AvatarStack, IconButton, Menu, type MenuItem, Row, Switch } from '@ismou-workspace/ui';
import { DotsThreeIcon, type Icon } from '@phosphor-icons/react';
import { useMessages } from '../../translations';

export interface CalendarRowProps {
  name: string;
  line: string;
  icon: Icon;
  tint: Tint;
  /** Who else reaches it. */
  faces?: readonly Account[] | undefined;
  shown: boolean;
  onShown: () => void;
  menu: MenuItem[];
}

export function CalendarRow({
  name,
  line,
  icon,
  tint,
  faces,
  shown,
  onShown,
  menu,
}: CalendarRowProps) {
  const t = useMessages();
  return (
    <Row
      media={{ icon, tint }}
      title={name}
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
          <Menu
            align="end"
            items={menu}
            trigger={
              <IconButton icon={DotsThreeIcon} weight="bold" label={t.calendars.actions(name)} />
            }
          />
        </>
      }
    />
  );
}
