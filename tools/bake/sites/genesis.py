"""Genesis: the town is planned by tools/bake/genesis.py (wall, streets, plots, halls, the grounds outside); this only
hands its description to site.py. Bake it with: python3 tools/bake/genesis.py"""
import genesis
SITE = genesis.site()
