import asyncio

from sqlalchemy import text
from database import engine


async def main():
    try:
        async with engine.connect() as connection:
            result = await connection.execute(
                text("SELECT 1")
            )
            print("Database connected:", result.scalar())
    finally:
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())