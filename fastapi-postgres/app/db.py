import os

from psycopg_pool import AsyncConnectionPool

# DATABASE_URL is set by Jetway at runtime. open=False: the pool connects when
# the app starts (see main.lifespan), never at import or build time.
pool = AsyncConnectionPool(os.environ.get("DATABASE_URL", ""), min_size=1, max_size=10, open=False)
