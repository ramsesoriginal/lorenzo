import { EmbedBuilder, type HexColorString } from "discord.js";
import { gmWords } from "./gm-title.js";
import type { MyProfile } from "./lorenzo-client.js";

// Matches MembershipRole's own three values (apps/api/src/lorenzo_api/models/
// membership.py), in the words a person reads (ADR 0194, 0219): there's no "member"
// role at all - an ordinary player who isn't an Owner, Organizer or Author simply has
// no Membership row, which is the normal, expected case, not a gap to flag.
const ROLE_LABELS: Readonly<Record<string, string>> = {
  owner: "Owner",
  orga: "Organizer",
  author: "Author",
};

const NOT_SET = "(not set)";

/**
 * Renders `/whoami`'s answer (ADR 0050/0060) - pure function, no Discord
 * API calls, tested against plain fixture data like every other
 * `format-*.ts` module. Deliberately doesn't show the one raw id `/me`
 * itself still carries alongside the profile fields (`authgear_subject_id`)
 * - an internal identifier, not anything a player would recognize as "who
 * they are." Private/ephemeral only (commands/whoami.ts) - shows every
 * profile field, including `email`, since this is the caller looking at
 * their own identity; contrast `/introduce` (format-introduce.ts), which
 * posts a deliberately narrower, public subset.
 */
export function formatWhoamiEmbed(profile: MyProfile): EmbedBuilder {
  const embed = new EmbedBuilder().setTitle("You're linked as...").setThumbnail(profile.pictureUrl);

  // apps/api validates this as `^#[0-9A-Fa-f]{6}$` at the schema boundary
  // (ADR 0060) before it's ever stored, so the cast is safe whenever it's
  // non-null - never constructed client-side.
  if (profile.color) embed.setColor(profile.color as HexColorString);

  embed.addFields({
    name: "Identity",
    value: [
      `**Display name:** ${profile.displayName ?? NOT_SET}`,
      `**Nickname:** ${profile.nickname ?? NOT_SET}`,
      `**Pronouns:** ${profile.pronouns ?? NOT_SET}`,
      `**Email:** ${profile.email ?? NOT_SET}`,
    ].join("\n"),
  });

  if (profile.bio) {
    embed.addFields({ name: "Bio", value: profile.bio });
  }

  if (profile.locales.length > 0) {
    embed.addFields({ name: "Locales", value: profile.locales.join(", ") });
  }

  embed.addFields({
    name: "Role in this library",
    value: profile.membershipRole
      ? (ROLE_LABELS[profile.membershipRole] ?? profile.membershipRole)
      : "Player (no library-wide admin role)",
  });

  embed.addFields({
    name: profile.characters.length === 1 ? "Character" : "Characters",
    value:
      profile.characters.length > 0
        ? profile.characters.map((character) => character.name).join(", ")
        : "None yet.",
  });

  if (profile.gmCampaigns.length > 0) {
    // Every campaign the caller GMs, in any library: the title only when they all agree
    // on it, "GM" otherwise (ADR 0294).
    const count = profile.gmCampaigns.length;
    const title = gmWords(profile.gmCampaigns).singular;
    embed.addFields({
      name: title,
      value: `${title} for ${count} campaign${count === 1 ? "" : "s"} (may include campaigns outside this server's own library).`,
    });
  }

  return embed;
}
