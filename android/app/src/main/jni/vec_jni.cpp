#include <jni.h>
#include <sqlite3.h>
#include <string>

#define SQLITE_CORE
#define SQLITE_VEC_STATIC
#include "sqlite-vec.h"

static std::string fromJ(JNIEnv *env, jstring value) {
  if (value == nullptr) {
    return "";
  }
  const char *chars = env->GetStringUTFChars(value, nullptr);
  std::string out = chars == nullptr ? "" : chars;
  if (chars != nullptr) {
    env->ReleaseStringUTFChars(value, chars);
  }
  return out;
}

static jstring toJ(JNIEnv *env, const std::string &value) {
  return env->NewStringUTF(value.c_str());
}

static std::string execError(sqlite3 *db, const char *fallback) {
  const char *msg = sqlite3_errmsg(db);
  return msg == nullptr ? fallback : msg;
}

extern "C" JNIEXPORT jlong JNICALL
Java_com_pocketpal_memory_VecStore_nativeOpen(JNIEnv *env, jclass, jstring jpath) {
  const std::string path = fromJ(env, jpath);
  sqlite3 *db = nullptr;
  if (sqlite3_open(path.c_str(), &db) != SQLITE_OK || db == nullptr) {
    if (db != nullptr) {
      sqlite3_close(db);
    }
    return 0;
  }
  if (sqlite3_vec_init(db, nullptr, nullptr) != SQLITE_OK) {
    sqlite3_close(db);
    return 0;
  }
  char *err = nullptr;
  const char *sql =
      "CREATE TABLE IF NOT EXISTS memories("
      "id INTEGER PRIMARY KEY, body TEXT NOT NULL, created INTEGER NOT NULL);"
      "CREATE VIRTUAL TABLE IF NOT EXISTS memory_vec USING vec0(embedding float[128]);";
  if (sqlite3_exec(db, sql, nullptr, nullptr, &err) != SQLITE_OK) {
    if (err != nullptr) {
      sqlite3_free(err);
    }
    sqlite3_close(db);
    return 0;
  }
  return reinterpret_cast<jlong>(db);
}

extern "C" JNIEXPORT void JNICALL
Java_com_pocketpal_memory_VecStore_nativeClose(JNIEnv *, jclass, jlong handle) {
  auto *db = reinterpret_cast<sqlite3 *>(handle);
  if (db != nullptr) {
    sqlite3_close(db);
  }
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_pocketpal_memory_VecStore_nativeBackup(JNIEnv *env, jclass, jlong handle, jstring jdest) {
  auto *db = reinterpret_cast<sqlite3 *>(handle);
  sqlite3 *dest = nullptr;
  const std::string path = fromJ(env, jdest);
  if (sqlite3_open(path.c_str(), &dest) != SQLITE_OK || dest == nullptr) {
    if (dest != nullptr) {
      sqlite3_close(dest);
    }
    return toJ(env, "no se pudo abrir el respaldo");
  }
  sqlite3_backup *backup = sqlite3_backup_init(dest, "main", db, "main");
  if (backup == nullptr) {
    std::string err = execError(dest, "backup init");
    sqlite3_close(dest);
    return toJ(env, err);
  }
  sqlite3_backup_step(backup, -1);
  sqlite3_backup_finish(backup);
  sqlite3_close(dest);
  return nullptr;
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_pocketpal_memory_VecStore_nativeRestore(JNIEnv *env, jclass, jlong handle, jstring jsrc) {
  auto *db = reinterpret_cast<sqlite3 *>(handle);
  sqlite3 *src = nullptr;
  const std::string path = fromJ(env, jsrc);
  if (sqlite3_open(path.c_str(), &src) != SQLITE_OK || src == nullptr) {
    if (src != nullptr) {
      sqlite3_close(src);
    }
    return toJ(env, "no se pudo abrir el respaldo");
  }
  sqlite3_backup *backup = sqlite3_backup_init(db, "main", src, "main");
  if (backup == nullptr) {
    std::string err = execError(db, "restore init");
    sqlite3_close(src);
    return toJ(env, err);
  }
  sqlite3_backup_step(backup, -1);
  sqlite3_backup_finish(backup);
  sqlite3_close(src);
  return nullptr;
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_pocketpal_memory_VecStore_nativeInsert(
    JNIEnv *env, jclass, jlong handle, jstring jbody, jstring jvec) {
  auto *db = reinterpret_cast<sqlite3 *>(handle);
  const std::string body = fromJ(env, jbody);
  const std::string vec = fromJ(env, jvec);
  sqlite3_stmt *stmt = nullptr;
  if (sqlite3_prepare_v2(db, "INSERT INTO memories(body, created) VALUES (?, strftime('%s','now'))", -1, &stmt, nullptr) != SQLITE_OK) {
    return toJ(env, execError(db, "insert"));
  }
  sqlite3_bind_text(stmt, 1, body.c_str(), -1, SQLITE_TRANSIENT);
  if (sqlite3_step(stmt) != SQLITE_DONE) {
    std::string err = execError(db, "insert step");
    sqlite3_finalize(stmt);
    return toJ(env, err);
  }
  sqlite3_finalize(stmt);
  const sqlite3_int64 id = sqlite3_last_insert_rowid(db);
  if (sqlite3_prepare_v2(db, "INSERT INTO memory_vec(rowid, embedding) VALUES (?, ?)", -1, &stmt, nullptr) != SQLITE_OK) {
    return toJ(env, execError(db, "vec insert"));
  }
  sqlite3_bind_int64(stmt, 1, id);
  sqlite3_bind_text(stmt, 2, vec.c_str(), -1, SQLITE_TRANSIENT);
  if (sqlite3_step(stmt) != SQLITE_DONE) {
    std::string err = execError(db, "vec step");
    sqlite3_finalize(stmt);
    return toJ(env, err);
  }
  sqlite3_finalize(stmt);
  return toJ(env, std::to_string(id));
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_pocketpal_memory_VecStore_nativeSearch(JNIEnv *env, jclass, jlong handle, jstring jvec, jint limit) {
  auto *db = reinterpret_cast<sqlite3 *>(handle);
  const std::string vec = fromJ(env, jvec);
  sqlite3_stmt *stmt = nullptr;
  const char *sql =
      "SELECT m.id, m.body, v.distance FROM memory_vec v "
      "JOIN memories m ON m.id = v.rowid "
      "WHERE v.embedding MATCH ? ORDER BY v.distance LIMIT ?";
  if (sqlite3_prepare_v2(db, sql, -1, &stmt, nullptr) != SQLITE_OK) {
    return toJ(env, std::string("ERR ") + execError(db, "search"));
  }
  sqlite3_bind_text(stmt, 1, vec.c_str(), -1, SQLITE_TRANSIENT);
  sqlite3_bind_int(stmt, 2, limit);
  std::string json = "[";
  bool first = true;
  while (sqlite3_step(stmt) == SQLITE_ROW) {
    if (!first) {
      json += ",";
    }
    first = false;
    const auto id = sqlite3_column_int64(stmt, 0);
    const unsigned char *body = sqlite3_column_text(stmt, 1);
    const double distance = sqlite3_column_double(stmt, 2);
    json += "{\"id\":" + std::to_string(id) + ",\"text\":";
    json += "\"";
    if (body != nullptr) {
      for (const unsigned char *p = body; *p != 0; ++p) {
        if (*p == '"' || *p == '\\') {
          json += '\\';
        }
        if (*p == '\n') {
          json += "\\n";
          continue;
        }
        json += static_cast<char>(*p);
      }
    }
    json += "\",\"distance\":" + std::to_string(distance) + "}";
  }
  sqlite3_finalize(stmt);
  json += "]";
  return toJ(env, json);
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_pocketpal_memory_VecStore_nativeList(JNIEnv *env, jclass, jlong handle) {
  auto *db = reinterpret_cast<sqlite3 *>(handle);
  sqlite3_stmt *stmt = nullptr;
  if (sqlite3_prepare_v2(db, "SELECT id, body FROM memories ORDER BY id DESC LIMIT 200", -1, &stmt, nullptr) != SQLITE_OK) {
    return toJ(env, "[]");
  }
  std::string json = "[";
  bool first = true;
  while (sqlite3_step(stmt) == SQLITE_ROW) {
    if (!first) {
      json += ",";
    }
    first = false;
    const auto id = sqlite3_column_int64(stmt, 0);
    const unsigned char *body = sqlite3_column_text(stmt, 1);
    json += "{\"id\":" + std::to_string(id) + ",\"text\":\"";
    if (body != nullptr) {
      for (const unsigned char *p = body; *p != 0; ++p) {
        if (*p == '"' || *p == '\\') {
          json += '\\';
        }
        if (*p == '\n') {
          json += "\\n";
          continue;
        }
        json += static_cast<char>(*p);
      }
    }
    json += "\"}";
  }
  sqlite3_finalize(stmt);
  json += "]";
  return toJ(env, json);
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_pocketpal_memory_VecStore_nativeDelete(JNIEnv *env, jclass, jlong handle, jlong id) {
  auto *db = reinterpret_cast<sqlite3 *>(handle);
  sqlite3_stmt *stmt = nullptr;
  sqlite3_prepare_v2(db, "DELETE FROM memory_vec WHERE rowid = ?", -1, &stmt, nullptr);
  sqlite3_bind_int64(stmt, 1, id);
  sqlite3_step(stmt);
  sqlite3_finalize(stmt);
  sqlite3_prepare_v2(db, "DELETE FROM memories WHERE id = ?", -1, &stmt, nullptr);
  sqlite3_bind_int64(stmt, 1, id);
  sqlite3_step(stmt);
  sqlite3_finalize(stmt);
  return nullptr;
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_pocketpal_memory_VecStore_nativeReplace(
    JNIEnv *env, jclass, jlong handle, jlong id, jstring jbody, jstring jvec) {
  auto *db = reinterpret_cast<sqlite3 *>(handle);
  const std::string body = fromJ(env, jbody);
  const std::string vec = fromJ(env, jvec);
  sqlite3_stmt *stmt = nullptr;
  if (sqlite3_prepare_v2(db, "UPDATE memories SET body = ? WHERE id = ?", -1, &stmt, nullptr) != SQLITE_OK) {
    return toJ(env, execError(db, "update"));
  }
  sqlite3_bind_text(stmt, 1, body.c_str(), -1, SQLITE_TRANSIENT);
  sqlite3_bind_int64(stmt, 2, id);
  sqlite3_step(stmt);
  sqlite3_finalize(stmt);
  sqlite3_prepare_v2(db, "DELETE FROM memory_vec WHERE rowid = ?", -1, &stmt, nullptr);
  sqlite3_bind_int64(stmt, 1, id);
  sqlite3_step(stmt);
  sqlite3_finalize(stmt);
  if (sqlite3_prepare_v2(db, "INSERT INTO memory_vec(rowid, embedding) VALUES (?, ?)", -1, &stmt, nullptr) != SQLITE_OK) {
    return toJ(env, execError(db, "reindex"));
  }
  sqlite3_bind_int64(stmt, 1, id);
  sqlite3_bind_text(stmt, 2, vec.c_str(), -1, SQLITE_TRANSIENT);
  if (sqlite3_step(stmt) != SQLITE_DONE) {
    std::string err = execError(db, "reindex step");
    sqlite3_finalize(stmt);
    return toJ(env, err);
  }
  sqlite3_finalize(stmt);
  return nullptr;
}
