"""Mermaid Cove and the Drowned Strand (the old game's two wild stretches on the bay's far shore, tools/bake/old/
levels/world.json `wild.areas`: the sirens' cove about [-172, -624], the drowned sailors' strand about [-171, -696]).
On the beta's ground the cove's old middle is open water nine metres deep (the bay was deepened), so both stand on
the strand that is left: the narrow beach along z -695 .. -676 between x -240 and -110. The sirens at the water's
edge in the east of it, by two standing stones; the drowned in the west, where the old wreck lay, among what the
sea gave back of its cargo. No one lives here.
Left out: the wreck itself (upright timber boxes make posts, not a hull's ribs; no boat drawn up on the sand either:
the bake knows boats only afloat; no log pile: the sand slopes too much for one). Baked by tools/bake/site.py."""
SITE = {
    'id': 'mermaidcove', 'title': 'Mermaid Cove', 'origin': [0, 0],
    'note': "the old game's Mermaid Cove and Drowned Strand on the bay's far shore; baked by tools/bake/site.py from tools/bake/sites/mermaidcove.py",
    'props': [
        # the sirens' stones, at the water's edge
        {'kind': 'standing_stone', 'pos': [-147.0, -679.4], 'rot': 0, 'h': 2.6}, {'kind': 'standing_stone', 'pos': [-131.0, -678.4], 'rot': 0, 'h': 2.2},
        {'kind': 'crab_pot', 'pos': [-177.5, -678.5]}, {'kind': 'crab_pot', 'pos': [-176.4, -679.0]},
        {'kind': 'net_rack', 'pos': [-163.0, -678.2], 'rot': 0},
        # the wreck's cargo on the strand
        {'kind': 'crate', 'pos': [-221.0, -692.5]}, {'kind': 'crate', 'pos': [-219.8, -693.3]}, {'kind': 'crate', 'pos': [-205.5, -690.5]},
        {'kind': 'barrel', 'pos': [-214.0, -691.5]}, {'kind': 'barrel', 'pos': [-226.5, -694.6]}, {'kind': 'barrel', 'pos': [-198.0, -689.0]},
        {'kind': 'crate', 'pos': [-211.0, -686.0]}, {'kind': 'barrel', 'pos': [-233.0, -695.4]},
    ],
    'foes': [
        {'id': 'mc_siren1', 'kind': 'siren', 'at': [-172.0, -681.0], 'leash': 25, 'back': 600},
        {'id': 'mc_siren2', 'kind': 'siren', 'at': [-154.0, -680.5], 'leash': 25, 'back': 600},
        {'id': 'mc_siren3', 'kind': 'siren', 'at': [-138.5, -679.5], 'leash': 25, 'back': 600},
        {'id': 'mc_siren4', 'kind': 'siren', 'at': [-123.0, -679.0], 'leash': 25, 'back': 600},
        {'id': 'mc_drowned1', 'kind': 'drowned', 'at': [-229.0, -693.5], 'leash': 25, 'back': 600},
        {'id': 'mc_drowned2', 'kind': 'drowned', 'at': [-217.0, -690.0], 'leash': 25, 'back': 600},
        {'id': 'mc_drowned3', 'kind': 'drowned', 'at': [-208.0, -691.5], 'leash': 25, 'back': 600},
        {'id': 'mc_drowned4', 'kind': 'drowned', 'at': [-201.0, -692.5], 'leash': 25, 'back': 600},
        {'id': 'mc_drowned5', 'kind': 'drowned', 'at': [-192.0, -688.5], 'leash': 25, 'back': 600},
    ],
}
