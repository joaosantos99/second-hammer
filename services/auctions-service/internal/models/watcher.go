package models

import "context"

func AddWatcher(ctx context.Context, db DBTX, auctionID, userID int64) error {
	_, err := db.Exec(ctx, `
		INSERT INTO watchers (auction_id, user_id) VALUES ($1, $2)
		ON CONFLICT DO NOTHING`, auctionID, userID)
	return err
}

func RemoveWatcher(ctx context.Context, db DBTX, auctionID, userID int64) error {
	_, err := db.Exec(ctx, `DELETE FROM watchers WHERE auction_id = $1 AND user_id = $2`, auctionID, userID)
	return err
}

func WatcherIDs(ctx context.Context, db DBTX, auctionID int64) ([]int64, error) {
	rows, err := db.Query(ctx, `SELECT user_id FROM watchers WHERE auction_id = $1`, auctionID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	ids := []int64{}
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}
