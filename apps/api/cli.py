




from pydantic import EmailStr, TypeAdapter


from .core import audit, engine, hasher, sql

def create_admin(email, password):
    email = str(TypeAdapter(EmailStr).validate_python(email)).lower()
    if len(password) < 14 or len(password) > 128:
        raise ValueError("Пароль: 14–128 символов")
    with engine.begin() as db:
        sql(db, "lock table users in exclusive mode")
        if sql(db, "select count(*) from users where role='super'").scalar():
            raise ValueError("Первый администратор уже существует")
        id = sql(
            db,
            "insert into users(email,name,region,department,role,password) values(:e,'Администратор','Все','Центр','super',:p) returning id",
            e=email,
            p=hasher.hash(password),
        ).scalar()
        audit(db, id, "bootstrap")
